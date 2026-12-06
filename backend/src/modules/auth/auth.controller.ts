// HTTP layer for auth: reads validated input, calls the service, sets cookies, sends the response.
import type { Request, Response } from "express";
import { type RequestMeta, authService } from "./auth.service.js";
import { clearAuthCookies, setAuthCookies } from "./cookies.js";
import { REFRESH_COOKIE } from "./tokens.js";

const meta = (req: Request): RequestMeta => ({ ip: req.ip, userAgent: req.header("user-agent") });

export const authController = {
  async register(req: Request, res: Response) {
    const { userId, organizationId, tokens } = await authService.register(res.locals.body, meta(req));
    setAuthCookies(res, tokens);
    res.status(201).json({ data: { userId, organizationId } });
  },

  async login(req: Request, res: Response) {
    const tokens = await authService.login(res.locals.body, meta(req));
    setAuthCookies(res, tokens);
    res.json({ data: { ok: true } });
  },

  async refresh(req: Request, res: Response) {
    try {
      const tokens = await authService.refresh(req.cookies?.[REFRESH_COOKIE], meta(req));
      setAuthCookies(res, tokens);
      res.json({ data: { ok: true } });
    } catch (err) {
      clearAuthCookies(res); // a dead refresh token should not stay in the browser
      throw err;
    }
  },

  async logout(req: Request, res: Response) {
    await authService.logout(req.cookies?.[REFRESH_COOKIE], meta(req));
    clearAuthCookies(res);
    res.status(204).end();
  },

  async logoutAll(req: Request, res: Response) {
    const revoked = await authService.logoutAll(req.user!.id, meta(req));
    clearAuthCookies(res);
    res.json({ data: { revokedSessions: revoked } });
  },

  async me(req: Request, res: Response) {
    res.json({ data: await authService.me(req.user!.id) });
  },
};
