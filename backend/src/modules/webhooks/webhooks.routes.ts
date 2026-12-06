import express, { Router } from "express";
import { env } from "../../config/env.js";
import { AppError, badRequest, serviceUnavailable } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { SIGNATURE_HEADER, verifySignature } from "./webhook-signature.js";
import { handleGitEvent } from "./webhooks.service.js";

// /api/v1/webhooks — called by external services, not browsers: no cookies, no CSRF check, no tenant
// middleware. Authenticity comes only from the HMAC signature over the raw body.
export const webhooksRouter = Router();

// Raw bytes, not parsed JSON: the signature is computed over exactly what was sent.
webhooksRouter.use(express.raw({ type: "application/json", limit: "64kb" }));

webhooksRouter.post("/git", async (req, res) => {
  if (!env.WEBHOOK_GIT_SECRET) throw serviceUnavailable("Webhook endpoint is not configured");
  if (!Buffer.isBuffer(req.body)) throw badRequest("Expected an application/json body");

  const check = verifySignature({
    header: req.header(SIGNATURE_HEADER),
    rawBody: req.body,
    secret: env.WEBHOOK_GIT_SECRET,
    toleranceSeconds: env.WEBHOOK_TOLERANCE_SECONDS,
  });
  if (!check.ok) {
    logger.warn({ reason: check.reason, ip: req.ip }, "Rejected webhook delivery");
    throw new AppError(401, "UNAUTHENTICATED", "Invalid webhook signature"); // the exact reason stays in our logs
  }

  let payload: unknown;
  try {
    payload = JSON.parse(req.body.toString("utf8"));
  } catch {
    throw badRequest("Body is not valid JSON");
  }

  const outcome = await handleGitEvent(payload);
  logger.info({ provider: "git", ...outcome }, "Webhook handled");
  res.json({ data: outcome });
});
