// Notification job: turns one activity row into notifications (and runs workflow rules).
//
// Retry-safe by design — the job can run twice, crash halfway, or be re-queued by an admin:
//   - every notification has a dedupe key, unique per user in PostgreSQL ("activity:<id>"),
//     and is inserted with ON CONFLICT DO NOTHING (skipDuplicates);
//   - only rows that were really inserted are pushed to the browser (and emailed);
//   - a workflow "assign" is skipped if the task already has that assignee.
import type { ActivityLog, Prisma } from "../../generated/prisma/client.js";
import type { NotificationType } from "../../generated/prisma/enums.js";
import { recordActivity } from "../../lib/activity.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import { tasksRepository } from "../../modules/tasks/tasks.repository.js";
import { realtime } from "../../realtime/socket.js";
import { publishActivity } from "../publish.js";
import { enqueueEmail } from "../queues.js";

type Changes = Record<string, { from?: unknown; to?: unknown } | unknown>;

export interface NewNotification {
  organizationId: string;
  userId: string;
  type: NotificationType;
  dedupeKey: string;
  taskId: string | null;
  title: string;
}

/** Inserts notifications, ignoring ones that already exist, and pushes only the new ones live. */
export async function createNotifications(items: NewNotification[]) {
  if (items.length === 0) return [];
  const created = await prisma.notification.createManyAndReturn({ data: items, skipDuplicates: true });
  for (const n of created) {
    realtime.toUser(n.userId, "notification", { id: n.id, type: n.type, title: n.title, taskId: n.taskId, organizationId: n.organizationId });
    enqueueEmail({ kind: "notification", notificationId: n.id }); // A08: also by email (skipped if read first)
  }
  return created;
}

const toValue = (change: unknown) => (change && typeof change === "object" && "to" in change ? (change as { to: unknown }).to : undefined);

async function activeMemberIds(organizationId: string, userIds: (string | null | undefined)[]) {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return new Set<string>();
  const members = await prisma.membership.findMany({ where: { organizationId, userId: { in: ids } }, select: { userId: true } });
  return new Set(members.map((m) => m.userId));
}

export async function processActivity(activityId: string) {
  const activity = await prisma.activityLog.findUnique({ where: { id: activityId }, include: { actor: { select: { name: true } } } });
  if (!activity) return { created: 0 }; // organization deleted meanwhile: nothing to do, don't retry

  const changes = (activity.changes ?? {}) as Changes;
  const actorName = activity.actor?.name ?? "Automation";
  // Task activities point at the task; comments and attachments carry their task id in `changes`.
  const taskId = activity.entityType === "task" ? activity.entityId : (changes.taskId as string | undefined);
  if (!taskId) return { created: 0 };
  const task = await prisma.task.findFirst({ where: { id: taskId, organizationId: activity.organizationId } });
  if (!task) return { created: 0 }; // task deleted before the job ran

  const candidates: { userId: string | null | undefined; type: NotificationType; title: string }[] = [];
  const assignedTo = activity.action.endsWith("created") && activity.entityType === "task" ? (changes.assigneeId as string | null) : toValue(changes.assigneeId);
  if (typeof assignedTo === "string") {
    candidates.push({ userId: assignedTo, type: "TASK_ASSIGNED", title: `${actorName} assigned you "${task.title}"` });
  }
  const newStatus = toValue(changes.status);
  if (typeof newStatus === "string") {
    const title = `${actorName} moved "${task.title}" to ${newStatus.replace("_", " ")}`;
    candidates.push({ userId: task.assigneeId, type: "TASK_STATUS_CHANGED", title }, { userId: task.createdById, type: "TASK_STATUS_CHANGED", title });
  }
  if (activity.action === "comment.created") {
    const title = `${actorName} commented on "${task.title}"`;
    candidates.push({ userId: task.assigneeId, type: "COMMENT_ADDED", title }, { userId: task.createdById, type: "COMMENT_ADDED", title });
  }

  // Never notify the person who made the change; only people who are still members.
  const members = await activeMemberIds(activity.organizationId, candidates.map((c) => c.userId));
  const seen = new Set<string>();
  const items: NewNotification[] = [];
  for (const c of candidates) {
    if (!c.userId || c.userId === activity.actorId || !members.has(c.userId) || seen.has(c.userId)) continue;
    seen.add(c.userId);
    items.push({ organizationId: activity.organizationId, userId: c.userId, type: c.type, dedupeKey: `activity:${activity.id}`, taskId: task.id, title: c.title });
  }
  const created = await createNotifications(items);

  if (typeof newStatus === "string") await runWorkflowRules(activity, task.id, newStatus);
  return { created: created.length };
}

/** "When a task moves to <status> → notify / assign <user>". Rules for any project or for the task's project. */
async function runWorkflowRules(activity: ActivityLog, taskId: string, toStatus: string) {
  const task = await prisma.task.findFirst({ where: { id: taskId, organizationId: activity.organizationId } });
  if (!task) return;
  const rules = await prisma.workflowRule.findMany({
    where: {
      organizationId: activity.organizationId,
      enabled: true,
      toStatus: toStatus as Prisma.WorkflowRuleWhereInput["toStatus"],
      OR: [{ projectId: null }, { projectId: task.projectId }],
    },
    orderBy: { createdAt: "asc" },
  });

  for (const rule of rules) {
    if (rule.action === "NOTIFY_USER") {
      await createNotifications([
        {
          organizationId: activity.organizationId,
          userId: rule.targetUserId,
          type: "WORKFLOW",
          dedupeKey: `rule:${rule.id}:activity:${activity.id}`,
          taskId: task.id,
          title: `Rule "${rule.name}": "${task.title}" moved to ${toStatus.replace("_", " ")}`,
        },
      ]);
      continue;
    }

    // ASSIGN_USER — idempotent: if already assigned (e.g. this job is a retry), do nothing.
    const current = await prisma.task.findFirst({ where: { id: task.id, organizationId: activity.organizationId } });
    if (!current || current.assigneeId === rule.targetUserId) continue;
    const assignable = await tasksRepository.findAssignableMember(activity.organizationId, rule.targetUserId);
    if (!assignable) {
      logger.warn({ ruleId: rule.id }, "Workflow rule target is no longer an assignable member; skipped");
      continue;
    }
    const result = await prisma.$transaction(async (tx) => {
      // Same optimistic lock as user edits: if someone changed the task meanwhile, this throws and the job retries.
      const ok = await tasksRepository.updateIfVersion(activity.organizationId, current.id, current.version, { assigneeId: rule.targetUserId }, tx);
      if (!ok) throw new Error(`Task ${current.id} changed while applying rule ${rule.id}; will retry`);
      const log = await recordActivity(tx, { organizationId: activity.organizationId, userId: null }, {
        entityType: "task",
        entityId: current.id,
        action: "task.updated",
        changes: {
          assigneeId: { from: current.assigneeId, to: rule.targetUserId },
          version: { from: current.version, to: current.version + 1 },
          workflowRule: { id: rule.id, name: rule.name },
        },
      });
      return log;
    });
    publishActivity(result, { projectId: current.projectId, taskId: current.id, version: current.version + 1 });
  }
}
