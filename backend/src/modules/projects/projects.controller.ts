import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import { projectsService } from "./projects.service.js";

export const projectsController = {
  async list(req: Request, res: Response) {
    res.json(await projectsService.list(orgContext(req), res.locals.query));
  },

  async get(req: Request, res: Response) {
    res.json({ data: await projectsService.get(orgContext(req), parseId(req.params.projectId, "Project")) });
  },

  async create(req: Request, res: Response) {
    res.status(201).json({ data: await projectsService.create(orgContext(req), res.locals.body) });
  },

  async update(req: Request, res: Response) {
    const project = await projectsService.update(orgContext(req), parseId(req.params.projectId, "Project"), res.locals.body);
    res.json({ data: project });
  },

  async remove(req: Request, res: Response) {
    await projectsService.remove(orgContext(req), parseId(req.params.projectId, "Project"));
    res.status(204).end();
  },
};
