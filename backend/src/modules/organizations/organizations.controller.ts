import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import { organizationsService } from "./organizations.service.js";

export const organizationsController = {
  async get(req: Request, res: Response) {
    res.json({ data: await organizationsService.get(orgContext(req)) });
  },

  async update(req: Request, res: Response) {
    res.json({ data: await organizationsService.update(orgContext(req), res.locals.body) });
  },

  async listMembers(req: Request, res: Response) {
    res.json(await organizationsService.listMembers(req.membership!.organizationId, res.locals.query));
  },

  async changeRole(req: Request, res: Response) {
    const membership = await organizationsService.changeRole(
      orgContext(req),
      parseId(req.params.membershipId, "Member"),
      res.locals.body.role,
    );
    res.json({ data: membership });
  },

  async removeMember(req: Request, res: Response) {
    await organizationsService.removeMember(orgContext(req), parseId(req.params.membershipId, "Member"));
    res.status(204).end();
  },
};
