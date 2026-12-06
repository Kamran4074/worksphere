// Queue definitions and the functions the rest of the app uses to enqueue work.
// Rule: enqueue only AFTER the database transaction has committed, and never let a Redis problem
// fail the user's request (the change itself is already saved).
import { type JobsOptions, Queue } from "bullmq";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { createRedis } from "../lib/redis.js";
import type { EmailJob } from "./processors/email.js";

export const QUEUES = {
  notifications: "notifications",
  reminders: "reminders",
  analytics: "analytics-refresh",
  email: "email",
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/** Retries with exponential backoff: 2 s, 4 s, 8 s, 16 s. After 5 failed attempts → dead-letter (failed_jobs). */
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 2000 },
  removeOnComplete: { age: 24 * 3600, count: 5000 }, // keep completed ids for a day: a duplicate add is ignored
  removeOnFail: { age: 7 * 24 * 3600 },
};

const queues = new Map<QueueName, Queue>();

export function getQueue(name: QueueName): Queue {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: createRedis("command"), prefix: env.QUEUE_PREFIX, defaultJobOptions: DEFAULT_JOB_OPTIONS });
    queue.on("error", (err) => logger.warn({ err: err.message, queue: name }, "Queue error"));
    queues.set(name, queue);
  }
  return queue;
}

export async function closeQueues() {
  await Promise.all([...queues.values()].map((q) => q.close().catch(() => undefined)));
  queues.clear();
}

/** Fire-and-forget wrapper: logs a failed enqueue instead of throwing into the request. */
function safely(what: string, fn: () => Promise<unknown>) {
  fn().catch((err: Error) => logger.error({ err: err.message, what }, "Could not enqueue background job"));
}

/**
 * One notification job per activity row. The job id is derived from the activity id, so adding the
 * same activity twice (e.g. a retried request) creates only one job — BullMQ ignores duplicate ids.
 */
export function enqueueActivity(activityId: string) {
  safely("notifications", () => getQueue(QUEUES.notifications).add("activity", { activityId }, { jobId: `activity-${activityId}` }));
}

/**
 * Recompute a project's analytics a few seconds after a change. While a refresh is waiting, more changes
 * reuse the same job id, so ten quick edits cause one refresh, not ten.
 */
export function enqueueAnalyticsRefresh(organizationId: string, projectId: string) {
  safely("analytics", () =>
    getQueue(QUEUES.analytics).add(
      "project",
      { organizationId, projectId },
      { jobId: `analytics-${projectId}`, delay: 5000, removeOnComplete: true, attempts: 3 },
    ),
  );
}

/**
 * One email job per invitation / notification; the job id makes a duplicate enqueue a no-op.
 * Completed email jobs are removed at once: invitation jobs carry the one-time token, which should not
 * stay in Redis longer than needed. (Already-sent rows are skipped by the processor, not by the job id.)
 */
export function enqueueEmail(job: EmailJob) {
  const jobId = job.kind === "invitation" ? `invitation-${job.invitationId}` : `notification-${job.notificationId}`;
  safely("email", () => getQueue(QUEUES.email).add(job.kind, job, { jobId, removeOnComplete: true }));
}
