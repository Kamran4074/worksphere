// Inbound webhook from a (fictional) Git hosting provider: "commit.pushed" events that mention a task are
// linked to that task in its activity history, and open boards see it live.
//
// Exactly-once effect per event id: the webhook_events row (unique provider + event_id) is inserted in the
// SAME transaction as the effect. A redelivery — or two deliveries racing — finds the row and does nothing.
// If the effect fails, the row is rolled back too, so the provider's retry is processed normally.
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { publishActivity } from "../../jobs/publish.js";
import { recordActivity } from "../../lib/activity.js";
import { badRequest } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";

export const PROVIDER = "git";

const envelopeSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(100),
  data: z.record(z.string(), z.unknown()),
});

const commitPushedSchema = z.object({
  organization_id: z.uuid(),
  task_id: z.uuid(),
  commit: z.object({
    sha: z.string().regex(/^[0-9a-f]{7,40}$/i, "Invalid commit sha"),
    message: z.string().min(1).max(5000),
    author: z.string().min(1).max(200),
    url: z.url().max(500),
  }),
});

export type WebhookOutcome = { status: "processed" | "ignored" | "duplicate"; eventId: string };

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw badRequest("Invalid webhook payload", result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })));
  }
  return result.data;
}

export async function handleGitEvent(payload: unknown): Promise<WebhookOutcome> {
  const event = parse(envelopeSchema, payload);
  const commit = event.type === "commit.pushed" ? parse(commitPushedSchema, event.data) : null;

  const result = await prisma.$transaction(async (tx) => {
    // The task must belong to the organization named in the event (no cross-tenant linking).
    const task = commit ? await tx.task.findFirst({ where: { id: commit.task_id, organizationId: commit.organization_id } }) : null;
    const status = task ? "PROCESSED" : "IGNORED"; // unknown type or task: store and acknowledge, don't retry

    const inserted = await tx.webhookEvent.createMany({
      data: [{ provider: PROVIDER, eventId: event.id, type: event.type, organizationId: task?.organizationId ?? null, payload: payload as Prisma.InputJsonValue, status }],
      skipDuplicates: true, // INSERT ... ON CONFLICT (provider, event_id) DO NOTHING
    });
    if (inserted.count === 0) return { outcome: "duplicate" as const };
    if (!task || !commit) return { outcome: "ignored" as const };

    const activity = await recordActivity(tx, { organizationId: task.organizationId, userId: null }, {
      entityType: "task",
      entityId: task.id,
      action: "task.commit_linked",
      changes: {
        commit: { sha: commit.commit.sha.slice(0, 40), message: commit.commit.message.slice(0, 500), author: commit.commit.author, url: commit.commit.url },
        webhookEventId: event.id,
      },
    });
    return { outcome: "processed" as const, activity, task };
  });

  if (result.outcome === "processed") {
    publishActivity(result.activity, { projectId: result.task.projectId, taskId: result.task.id, version: result.task.version });
  }
  return { status: result.outcome, eventId: event.id };
}
