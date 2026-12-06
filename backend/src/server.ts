// Process entry point: HTTP server + Socket.IO + (optionally) job workers, with graceful shutdown.
import { createServer } from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { closeQueues } from "./jobs/queues.js";
import { startWorkers } from "./jobs/worker.js";
import { logger } from "./lib/logger.js";
import { closeMailer } from "./lib/mailer.js";
import { prisma } from "./lib/prisma.js";
import { closeRedis } from "./lib/redis.js";
import { storage } from "./lib/storage.js";
import { attachRealtime, realtime } from "./realtime/socket.js";

const server = createServer(createApp());
attachRealtime(server, env.APP_ORIGINS);
const workers = env.RUN_WORKER ? await startWorkers() : undefined;
if (env.S3_AUTO_CREATE_BUCKET) {
  // Local development convenience; never fatal (attachments just fail until storage is up).
  storage.ensureBucket().catch((err: Error) => logger.warn({ err: err.message }, "Object storage not reachable; attachments unavailable"));
}

server.listen(env.PORT, () => {
  logger.info(`WorkSphere API listening on http://localhost:${env.PORT}`);
});

// On SIGTERM (Docker/Render stop) or Ctrl+C: stop taking new requests and sockets, let the current job
// finish, then close Redis and the DB pool. A job interrupted by a hard kill is re-run (stalled job).
let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down");

  const forceExit = setTimeout(() => {
    logger.error("Forced shutdown after timeout");
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async () => {
    await workers?.close();
    await closeQueues();
    await closeRedis();
    closeMailer();
    await prisma.$disconnect();
    logger.info("Shutdown complete");
    process.exit(0);
  });
  void realtime.close(); // disconnects sockets so server.close() can finish
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
