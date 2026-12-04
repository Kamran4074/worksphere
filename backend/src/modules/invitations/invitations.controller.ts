import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import { authService } from "../auth/auth.service.js";
import { setAuthCookies } from "../auth/cookies.js";
import { invitationsService } from "./invitations.service.js";

export const invitationsController = {
  async list(req: Request, res: Response) {
    res.json({ data: await invitationsService.list(orgContext(req)) });
  },

  async create(req: Request, res: Response) {
    res.status(201).json({ data: await invitationsService.create(orgContext(req), res.locals.body) });
  },

  async revoke(req: Request, res: Response) {
    await invitationsService.revoke(orgContext(req), parseId(req.params.invitationId, "Invitation"));
    res.status(204).end();
  },

  async accept(req: Request, res: Response) {
    const result = await invitationsService.accept(res.locals.body, req.user);
    if (result.newSession) setAuthCookies(res, await authService.issueTokens(result.userId));
    res.json({ data: { organizationId: result.organizationId, organizationName: result.organizationName } });
  },
};
