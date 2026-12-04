import type { RequestHandler } from "express";
import type { z } from "zod";
import { badRequest } from "../lib/errors.js";

type Source = "body" | "query" | "params";

/**
 * Validates req[source] with a Zod schema. On success the parsed (typed, trimmed, defaulted)
 * value is stored in res.locals[source]; on failure a 400 VALIDATION_ERROR is returned.
 */
export const validate =
  (schema: z.ZodType, source: Source = "body"): RequestHandler =>
  (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));
      return next(badRequest("Invalid request", details));
    }
    res.locals[source] = result.data;
    next();
  };
