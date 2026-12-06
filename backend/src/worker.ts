// Optional: run the job workers as their own process (`npm run worker`) with RUN_WORKER=false on the API.
// Live pushes need the API process's Socket.IO, so when workers run separately notifications are still
// stored (and appear on the next fetch) but are not pushed instantly.
import { closeQueues } from "./jobs/queues.js";
import { startWorkers } from "./jobs/worker.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { closeMailer } from "./lib/mailer.js";
import { closeRedis } from "./lib/redis.js";

const workers = await startWorkers();

async function shutdown(signal: string) {
  logger.info({ signal }, "Worker shutting down");
  await workers.close();
  await closeQueues();
  await closeRedis();
  closeMailer();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
