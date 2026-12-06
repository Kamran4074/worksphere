import type { Prisma, Task } from "../../generated/prisma/client.js";
import { publishActivity } from "../../jobs/publish.js";
import { diff, recordActivity } from "../../lib/activity.js";
import type { OrgContext } from "../../lib/context.js";
import { AppError, badRequest, forbidden, notFound } from "../../lib/errors.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { isManager } from "../../lib/permissions.js";
import { milestonesRepository } from "../milestones/milestones.repository.js";
import { projectsService } from "../projects/projects.service.js";
import { tasksRepository } from "./tasks.repository.js";
import { type CreateTaskInput, type ListTasksQuery, STATUS_TRANSITIONS, type UpdateTaskInput } from "./tasks.schema.js";

type Tx = Prisma.TransactionClient;

const fieldError = (field: string, message: string) => badRequest("Invalid request", [{ field, message }]);

/** Managers can change any task; members only tasks assigned to them or created by them. */
function assertCanModify(ctx: OrgContext, task: Task) {
  if (isManager(ctx.role)) return;
  if (ctx.role === "MEMBER" && (task.assigneeId === ctx.userId || task.createdById === ctx.userId)) return;
  throw forbidden("You can only change tasks assigned to you or created by you");
}

async function assertAssignable(ctx: OrgContext, assigneeId: string | null | undefined, tx: Tx) {
  if (!assigneeId) return;
  const member = await tasksRepository.findAssignableMember(ctx.organizationId, assigneeId, tx);
  if (!member) throw fieldError("assigneeId", "Assignee must be a member of this organization (auditors cannot be assigned)");
}

async function assertMilestoneInProject(ctx: OrgContext, milestoneId: string | null | undefined, projectId: string, tx: Tx) {
  if (!milestoneId) return;
  const milestone = await milestonesRepository.findById(ctx.organizationId, milestoneId, tx);
  if (!milestone || milestone.projectId !== projectId) throw fieldError("milestoneId", "Milestone must belong to the same project");
}

export class TaskConflictError extends AppError {
  constructor(current: unknown) {
    super(409, "CONFLICT", "This task was changed by someone else. Review the latest version and apply your change again.", {
      current,
    });
  }
}

export const tasksService = {
  async list(ctx: OrgContext, projectId: string, query: ListTasksQuery) {
    const project = await projectsService.getOrThrow(ctx, projectId);
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await tasksRepository.list(project.id, query, skip, take);
    return {
      data: rows.map(({ _count, ...t }) => ({ ...t, subtaskCount: _count.subtasks, commentCount: _count.comments })),
      meta: pageMeta(query, total),
    };
  },

  async get(ctx: OrgContext, taskId: string) {
    const task = await tasksRepository.findDetail(ctx.organizationId, taskId);
    if (!task) throw notFound("Task not found");
    return task;
  },

  async create(ctx: OrgContext, projectId: string, input: CreateTaskInput) {
    const project = await projectsService.getOrThrow(ctx, projectId);

    const { task, activity } = await prisma.$transaction(async (tx) => {
      if (input.parentTaskId) {
        const parent = await tasksRepository.findById(ctx.organizationId, input.parentTaskId, tx);
        if (!parent || parent.projectId !== project.id) throw fieldError("parentTaskId", "Parent task must be in the same project");
        if (parent.parentTaskId) throw fieldError("parentTaskId", "Subtasks cannot have their own subtasks");
      }
      await assertAssignable(ctx, input.assigneeId, tx);
      await assertMilestoneInProject(ctx, input.milestoneId, project.id, tx);

      const task = await tasksRepository.create(
        { ...input, organizationId: ctx.organizationId, projectId: project.id, createdById: ctx.userId },
        tx,
      );
      const activity = await recordActivity(tx, ctx, {
        entityType: "task",
        entityId: task.id,
        action: input.parentTaskId ? "subtask.created" : "task.created",
        changes: { title: task.title, projectId: project.id, parentTaskId: task.parentTaskId, assigneeId: task.assigneeId },
      });
      return { task, activity };
    });
    // After commit: live update, notification job, analytics refresh.
    publishActivity(activity, { projectId: task.projectId, taskId: task.id, version: task.version });
    return task;
  },

  /**
   * Update with optimistic locking (the capstone challenge):
   *  1. The client sends the `version` it last saw.
   *  2. UPDATE ... WHERE id = ? AND version = ? — only one of two simultaneous writers can match.
   *  3. The loser gets 409 CONFLICT with the current task, so nothing is silently overwritten.
   *  4. The change and its activity row are saved in the same transaction.
   */
  async update(ctx: OrgContext, taskId: string, input: UpdateTaskInput) {
    const { version, ...patch } = input;

    const { detail, activity } = await prisma.$transaction(async (tx) => {
      const task = await tasksRepository.findById(ctx.organizationId, taskId, tx);
      if (!task) throw notFound("Task not found");
      assertCanModify(ctx, task);

      if (task.version !== version) {
        throw new TaskConflictError(await tasksRepository.findDetail(ctx.organizationId, task.id, tx));
      }

      if (patch.status && patch.status !== task.status && !STATUS_TRANSITIONS[task.status].includes(patch.status)) {
        throw fieldError("status", `Cannot move a task from ${task.status} to ${patch.status}`);
      }
      if (patch.assigneeId !== undefined) await assertAssignable(ctx, patch.assigneeId, tx);
      if (patch.milestoneId !== undefined) await assertMilestoneInProject(ctx, patch.milestoneId, task.projectId, tx);

      const changes = diff(task, patch);
      if (Object.keys(changes).length === 0) {
        return { detail: await tasksRepository.findDetail(ctx.organizationId, task.id, tx), activity: null };
      }

      const completedAt =
        patch.status === undefined ? undefined : patch.status === "DONE" ? new Date() : null;

      const updated = await tasksRepository.updateIfVersion(
        ctx.organizationId,
        task.id,
        version,
        { ...patch, ...(completedAt !== undefined && { completedAt }) },
        tx,
      );
      if (!updated) {
        // Someone committed between our read and our write.
        throw new TaskConflictError(await tasksRepository.findDetail(ctx.organizationId, task.id, tx));
      }

      const activity = await recordActivity(tx, ctx, {
        entityType: "task",
        entityId: task.id,
        action: changes.status ? "task.status_changed" : "task.updated",
        changes: { ...changes, version: { from: version, to: version + 1 } },
      });
      return { detail: await tasksRepository.findDetail(ctx.organizationId, task.id, tx), activity };
    });
    if (activity && detail) publishActivity(activity, { projectId: detail.projectId, taskId: detail.id, version: detail.version });
    return detail;
  },

  async remove(ctx: OrgContext, taskId: string) {
    const { task, activity } = await prisma.$transaction(async (tx) => {
      const task = await tasksRepository.findById(ctx.organizationId, taskId, tx);
      if (!task) throw notFound("Task not found");
      await tasksRepository.delete(task.id, tx);
      const activity = await recordActivity(tx, ctx, {
        entityType: "task",
        entityId: task.id,
        action: "task.deleted",
        changes: { title: task.title, projectId: task.projectId },
      });
      return { task, activity };
    });
    publishActivity(activity, { projectId: task.projectId, taskId: task.id });
  },
};
