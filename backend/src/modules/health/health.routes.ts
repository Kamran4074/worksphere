import { Router } from "express";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";

export const healthRouter = Router();

/** Liveness: the process is up. Never touches dependencies. */
healthRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

/** Readiness: the API can serve traffic (database reachable). Redis check is added in A07. */
healthRouter.get("/ready", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ready", checks: { database: "ok" } });
  } catch (err) {
    logger.warn({ err, requestId: req.requestId }, "Readiness check failed");
    res.status(503).json({ status: "unavailable", checks: { database: "down" } });
  }
});
