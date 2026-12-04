import type { Request, Response } from "express";
import { organizationsService } from "./organizations.service.js";

export const organizationsController = {
  async listMembers(req: Request, res: Response) {
    res.json(await organizationsService.listMembers(req.membership!.organizationId, res.locals.query));
  },
};
