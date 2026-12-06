import { Router } from "express";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import { pingRedis } from "../../lib/redis.js";

export const healthRouter = Router();

/** Liveness: the process is up. Never touches dependencies. */
healthRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

/**
 * Readiness. The database is required (503 without it). Redis is not: without it the API still serves
 * requests, only jobs, live pushes and the cache pause — so we report "degraded" with 200.
 */
healthRouter.get("/ready", async (req, res) => {
  const [database, cache] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(() => "ok" as const, () => "down" as const),
    pingRedis(1000).then(() => "ok" as const, () => "down" as const),
  ]);
  const checks = { database, redis: cache };
  if (database === "down") {
    logger.warn({ checks, requestId: req.requestId }, "Readiness check failed");
    return res.status(503).json({ status: "unavailable", checks });
  }
  res.json({ status: cache === "ok" ? "ready" : "degraded", checks });
});
