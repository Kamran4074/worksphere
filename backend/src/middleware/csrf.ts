// Defense in depth against cross-site request forgery.
// Auth cookies are already SameSite=Lax (not sent on cross-site POST/PATCH/DELETE). In addition,
// state-changing requests that carry a browser Origin header must come from an allowed origin.
// Requests without Origin (Postman, curl, server-to-server) are not browser CSRF and are allowed.
import type { RequestHandler } from "express";
import { forbidden } from "../lib/errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const csrfOriginCheck =
  (allowedOrigins: string[]): RequestHandler =>
  (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.header("origin");
    if (origin && !allowedOrigins.includes(origin)) return next(forbidden("Cross-site request blocked"));
    if (!origin && req.header("sec-fetch-site") === "cross-site") return next(forbidden("Cross-site request blocked"));
    next();
  };
