// Dead-letter handling. A job that fails all its attempts is recorded in PostgreSQL (durable, unlike Redis)
// and can be re-queued by a platform admin once the cause is fixed. Processors are idempotent, so a
// re-queued job can never create duplicates.
import type { Job } from "bullmq";
import type { Prisma } from "../generated/prisma/client.js";
import { notFound } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { REDACTED } from "./processors/email.js";
import { type QueueName, QUEUES, getQueue } from "./queues.js";

/** Secrets never go into PostgreSQL: an invitation email job carries the one-time token. */
const SECRET_KEYS = new Set(["token"]);
function redact(data: unknown): Prisma.InputJsonValue {
  if (!data || typeof data !== "object") return (data ?? {}) as Prisma.InputJsonValue;
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, SECRET_KEYS.has(k) ? REDACTED : v])) as Prisma.InputJsonValue;
}

/** Called from the worker's "failed" event. Records the job only after its LAST attempt. */
export async function recordIfFinalFailure(queue: QueueName, job: Job | undefined, error: Error) {
  if (!job?.id) return;
  const attempts = job.opts.attempts ?? 1;
  if (job.attemptsMade < attempts) return; // BullMQ will retry it

  const row = { name: job.name, data: redact(job.data), error: error.message.slice(0, 2000), attempts: job.attemptsMade };
  await prisma.failedJob.upsert({
    where: { queue_jobId: { queue, jobId: job.id } },
    create: { queue, jobId: job.id, ...row },
    update: { ...row, failedAt: new Date(), retriedAt: null }, // failed again after a retry
  });
  logger.error({ queue, jobId: job.id, attempts: job.attemptsMade, err: error.message }, "Job moved to dead-letter (failed_jobs)");
}

export const failedJobs = {
  list(includeRetried: boolean) {
    return prisma.failedJob.findMany({
      where: includeRetried ? {} : { retriedAt: null },
      orderBy: { failedAt: "desc" },
      take: 100,
    });
  },

  /** Re-queue a dead-lettered job with its original id and data. */
  async retry(id: string) {
    const row = await prisma.failedJob.findUnique({ where: { id } });
    if (!row) throw notFound("Failed job not found");
    if (!Object.values(QUEUES).includes(row.queue as QueueName)) throw notFound("Unknown queue");

    const queue = getQueue(row.queue as QueueName);
    const existing = await queue.getJob(row.jobId);
    if (existing && (await existing.getState()) === "failed") {
      await existing.retry(); // still in Redis: retry in place (attempt counter reset)
    } else {
      if (existing) await existing.remove().catch(() => undefined);
      await queue.add(row.name, row.data, { jobId: row.jobId }); // Redis lost it (restart/eviction): add again
    }
    return prisma.failedJob.update({ where: { id }, data: { retriedAt: new Date() } });
  },

  async stats() {
    const counts = await Promise.all(
      Object.values(QUEUES).map(async (name) => [name, await getQueue(name).getJobCounts("waiting", "active", "delayed", "completed", "failed")] as const),
    );
    return Object.fromEntries(counts);
  },
};
