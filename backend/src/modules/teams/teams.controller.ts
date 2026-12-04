import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import { teamsService } from "./teams.service.js";

const teamId = (req: Request) => parseId(req.params.teamId, "Team");

export const teamsController = {
  async list(req: Request, res: Response) {
    res.json({ data: await teamsService.list(orgContext(req)) });
  },

  async get(req: Request, res: Response) {
    res.json({ data: await teamsService.get(orgContext(req), teamId(req)) });
  },

  async create(req: Request, res: Response) {
    res.status(201).json({ data: await teamsService.create(orgContext(req), res.locals.body) });
  },

  async update(req: Request, res: Response) {
    res.json({ data: await teamsService.update(orgContext(req), teamId(req), res.locals.body) });
  },

  async remove(req: Request, res: Response) {
    await teamsService.remove(orgContext(req), teamId(req));
    res.status(204).end();
  },

  async addMember(req: Request, res: Response) {
    res.status(201).json({ data: await teamsService.addMember(orgContext(req), teamId(req), res.locals.body.userId) });
  },

  async removeMember(req: Request, res: Response) {
    await teamsService.removeMember(orgContext(req), teamId(req), parseId(req.params.userId, "User"));
    res.status(204).end();
  },
};
