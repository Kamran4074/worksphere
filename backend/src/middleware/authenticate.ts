import type { RequestHandler } from "express";
import { forbidden, unauthenticated } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { ACCESS_COOKIE, verifyAccessToken } from "../modules/auth/tokens.js";

/** Reads the access token from the httpOnly cookie, or from `Authorization: Bearer` (Postman/tests). */
function readAccessToken(header: string | undefined, cookie: string | undefined): string | undefined {
  if (header?.startsWith("Bearer ")) return header.slice("Bearer ".length).trim();
  return cookie;
}

/**
 * Verifies the access token and loads the user.
 * Loading the user on every request means a deleted user or a removed admin flag takes effect immediately.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = readAccessToken(req.header("authorization"), req.cookies?.[ACCESS_COOKIE]);
  if (!token) return next(unauthenticated());

  const userId = verifyAccessToken(token);
  if (!userId) return next(unauthenticated("Session expired or invalid"));

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, isPlatformAdmin: true },
  });
  if (!user) return next(unauthenticated("Session expired or invalid"));

  req.user = user;
  next();
};

/** Like `authenticate`, but anonymous requests continue (req.user stays undefined). */
export const optionalAuthenticate: RequestHandler = async (req, _res, next) => {
  const token = readAccessToken(req.header("authorization"), req.cookies?.[ACCESS_COOKIE]);
  const userId = token ? verifyAccessToken(token) : null;
  if (userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, isPlatformAdmin: true },
    });
    if (user) req.user = user;
  }
  next();
};

/** Only platform administrators may continue. Must run after `authenticate`. */
export const requirePlatformAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user?.isPlatformAdmin) return next(forbidden());
  next();
};
