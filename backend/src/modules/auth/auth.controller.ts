// HTTP layer for auth: reads validated input, calls the service, sets cookies, sends the response.
import type { CookieOptions, Request, Response } from "express";
import { isProduction } from "../../config/env.js";
import { authService, type IssuedTokens } from "./auth.service.js";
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

function setAuthCookies(res: Response, tokens: IssuedTokens) {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...baseCookie, path: "/", maxAge: accessTokenTtlMs() });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...baseCookie,
    path: REFRESH_COOKIE_PATH,
    maxAge: refreshTokenTtlMs(),
  });
}

function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...baseCookie, path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...baseCookie, path: REFRESH_COOKIE_PATH });
}

export const authController = {
  async register(_req: Request, res: Response) {
    const { userId, organizationId, tokens } = await authService.register(res.locals.body);
    setAuthCookies(res, tokens);
    res.status(201).json({ data: { userId, organizationId } });
  },

  async login(_req: Request, res: Response) {
    const tokens = await authService.login(res.locals.body);
    setAuthCookies(res, tokens);
    res.json({ data: { ok: true } });
  },

  async refresh(req: Request, res: Response) {
    try {
      const tokens = await authService.refresh(req.cookies?.[REFRESH_COOKIE]);
      setAuthCookies(res, tokens);
      res.json({ data: { ok: true } });
    } catch (err) {
      clearAuthCookies(res); // a dead refresh token should not stay in the browser
      throw err;
    }
  },

  async logout(req: Request, res: Response) {
    await authService.logout(req.cookies?.[REFRESH_COOKIE]);
    clearAuthCookies(res);
    res.status(204).end();
  },

  async me(req: Request, res: Response) {
    res.json({ data: await authService.me(req.user!.id) });
  },
};
