import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { Prisma } from "../generated/prisma/client.js";

/** 404 for unknown routes, in the standard error format. */
export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: `Route ${req.method} ${req.path} not found`, requestId: req.requestId },
  });
};

/**
 * Single place that turns any thrown error into the standard error response.
 * Expected errors keep their message; unexpected ones are logged and returned as a generic 500
 * so stack traces and internal details never reach the client.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let appError: AppError;

  if (err instanceof AppError) {
    appError = err;
  } else if (err?.type === "entity.parse.failed") {
    appError = new AppError(400, "VALIDATION_ERROR", "Request body is not valid JSON");
  } else if (err?.type === "entity.too.large") {
    appError = new AppError(413, "VALIDATION_ERROR", "Request body is too large");
  } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    // Unique constraint hit (e.g. two requests registering the same email at the same moment).
    appError = new AppError(409, "CONFLICT", "A record with these details already exists");
  } else {
    logger.error({ err, requestId: req.requestId }, "Unhandled error");
    appError = new AppError(500, "INTERNAL_ERROR", "Something went wrong. Please try again later.");
  }

  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details !== undefined && { details: appError.details }),
      requestId: req.requestId,
    },
  });
};
