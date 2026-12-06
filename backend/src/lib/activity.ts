// Activity history. Always called with the transaction client of the change it describes,
// so the change and its history row are saved together or not at all.
import type { Prisma } from "../generated/prisma/client.js";
import type { OrgContext } from "./context.js";

export type EntityType = "organization" | "membership" | "invitation" | "team" | "project" | "milestone" | "task" | "comment" | "attachment";

export interface ActivityInput {
  entityType: EntityType;
  entityId: string;
  action: string; // e.g. "task.created", "task.updated", "task.status_changed"
  changes?: Record<string, unknown>;
}

/** Who made the change. `userId: null` = the system (e.g. a workflow rule). */
export type ActivityActor = Pick<OrgContext, "organizationId"> & { userId: string | null };

export function recordActivity(tx: Prisma.TransactionClient, ctx: ActivityActor, input: ActivityInput) {
  return tx.activityLog.create({
    data: {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      changes: (input.changes ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

function normalize(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return value ?? null;
}

/** Returns { field: { from, to } } for every field in `patch` whose value actually changes. */
export function diff<T extends object>(before: T, patch: Partial<T>): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(patch) as (keyof T)[]) {
    const from = normalize(before[key]);
    const to = normalize(patch[key]);
    if (JSON.stringify(from) !== JSON.stringify(to)) changes[key as string] = { from, to };
  }
  return changes;
}
