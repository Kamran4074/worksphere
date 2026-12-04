import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import { tasksService } from "./tasks.service.js";

export const tasksController = {
  async list(req: Request, res: Response) {
    res.json(await tasksService.list(orgContext(req), parseId(req.params.projectId, "Project"), res.locals.query));
  },

  async create(req: Request, res: Response) {
    const task = await tasksService.create(orgContext(req), parseId(req.params.projectId, "Project"), res.locals.body);
    res.status(201).json({ data: task });
  },

  async get(req: Request, res: Response) {
    res.json({ data: await tasksService.get(orgContext(req), parseId(req.params.taskId, "Task")) });
  },

  async update(req: Request, res: Response) {
    res.json({ data: await tasksService.update(orgContext(req), parseId(req.params.taskId, "Task"), res.locals.body) });
  },

  async remove(req: Request, res: Response) {
    await tasksService.remove(orgContext(req), parseId(req.params.taskId, "Task"));
    res.status(204).end();
  },
};
