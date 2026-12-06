// BullMQ workers. Safe across restarts:
//   - graceful shutdown waits for the job in progress (worker.close());
//   - if the process is killed hard, BullMQ notices the "stalled" job and runs it again;
//   - every processor is idempotent, so running a job twice is harmless.
import { type Job, type Processor, Worker } from "bullmq";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { createRedis } from "../lib/redis.js";
import { recordIfFinalFailure } from "./failed-jobs.js";
import { processAnalyticsRefresh } from "./processors/analytics-refresh.js";
import { type EmailJob, processEmail } from "./processors/email.js";
import { processActivity } from "./processors/notifications.js";
import { processDueReminders } from "./processors/reminders.js";
import { type QueueName, QUEUES, getQueue } from "./queues.js";

export const processors: Record<QueueName, Processor> = {
  [QUEUES.notifications]: (job: Job<{ activityId: string }>) => processActivity(job.data.activityId),
  [QUEUES.reminders]: () => processDueReminders(),
  [QUEUES.analytics]: (job: Job<{ organizationId: string; projectId: string }>) => processAnalyticsRefresh(job.data),
  [QUEUES.email]: (job: Job<EmailJob>) => processEmail(job.data),
};

export function startWorker(name: QueueName, processor: Processor = processors[name], concurrency = 5) {
  const worker = new Worker(name, processor, { connection: createRedis("worker"), prefix: env.QUEUE_PREFIX, concurrency });
  worker.on("failed", (job, err) => {
    logger.warn({ queue: name, jobId: job?.id, attempt: job?.attemptsMade, err: err.message }, "Job attempt failed");
    void recordIfFinalFailure(name, job, err).catch((e: Error) => logger.error({ err: e.message }, "Could not record failed job"));
  });
  worker.on("error", (err) => logger.warn({ queue: name, err: err.message }, "Worker error"));
  return worker;
}

export async function startWorkers() {
  const workers = Object.values(QUEUES).map((name) => startWorker(name));
  // Hourly due-date reminders. upsert = one schedule, even when several API instances start.
  await getQueue(QUEUES.reminders).upsertJobScheduler("due-reminders", { pattern: "0 * * * *" }, { name: "due-reminders" });
  logger.info({ queues: Object.values(QUEUES) }, "Job workers started");
  return {
    async close() {
      await Promise.all(workers.map((w) => w.close())); // waits for jobs in progress
    },
  };
}
