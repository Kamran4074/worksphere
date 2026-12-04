import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import { milestonesService } from "./milestones.service.js";

export const milestonesController = {
  async listByProject(req: Request, res: Response) {
    res.json({ data: await milestonesService.listByProject(orgContext(req), parseId(req.params.projectId, "Project")) });
  },

  async create(req: Request, res: Response) {
    const milestone = await milestonesService.create(orgContext(req), parseId(req.params.projectId, "Project"), res.locals.body);
    res.status(201).json({ data: milestone });
  },

  async update(req: Request, res: Response) {
    const milestone = await milestonesService.update(orgContext(req), parseId(req.params.milestoneId, "Milestone"), res.locals.body);
    res.json({ data: milestone });
  },

  async remove(req: Request, res: Response) {
    await milestonesService.remove(orgContext(req), parseId(req.params.milestoneId, "Milestone"));
    res.status(204).end();
  },
};
