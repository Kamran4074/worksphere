// Brute-force protection for authentication endpoints.
// In-memory store: correct for a single API instance. With several instances it would move to Redis (A07).
import type { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { AppError } from "../lib/errors.js";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

const tooMany = () => new AppError(429, "RATE_LIMITED", "Too many attempts. Please wait a few minutes and try again.");

/** Limits login attempts per IP + email, so one attacker cannot guess passwords for an account. */
export const createLoginRateLimiter = (max: number) =>
  rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit: max,
    standardHeaders: "draft-8", // RateLimit + Retry-After headers
    legacyHeaders: false,
    keyGenerator: (req: Request) => `${ipKeyGenerator(req.ip ?? "unknown")}|${String(req.body?.email ?? "").toLowerCase()}`,
    handler: (_req, _res, next) => next(tooMany()),
  });

/** General limit per IP for the other auth endpoints. */
export const createAuthRateLimiter = (max: number) =>
  rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit: max,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, _res, next) => next(tooMany()),
  });
