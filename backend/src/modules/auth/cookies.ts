// Auth cookie helpers, shared by the auth and invitations controllers.
import type { CookieOptions, Response } from "express";
import { isProduction } from "../../config/env.js";
import type { IssuedTokens } from "./auth.service.js";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  REFRESH_COOKIE_PATH,
  accessTokenTtlMs,
  refreshTokenTtlMs,
} from "./tokens.js";

const baseCookie: CookieOptions = {
  httpOnly: true, // JavaScript in the browser cannot read the tokens (protects against XSS theft)
  secure: isProduction, // HTTPS-only in production
  sameSite: "lax", // not sent on cross-site POSTs (basic CSRF protection)
};

export function setAuthCookies(res: Response, tokens: IssuedTokens) {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...baseCookie, path: "/", maxAge: accessTokenTtlMs() });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...baseCookie,
    path: REFRESH_COOKIE_PATH,
    maxAge: refreshTokenTtlMs(),
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...baseCookie, path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...baseCookie, path: REFRESH_COOKIE_PATH });
}
