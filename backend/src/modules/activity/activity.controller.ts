import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import { activityService } from "./activity.service.js";

export const activityController = {
  async list(req: Request, res: Response) {
    res.json(await activityService.list(orgContext(req), res.locals.query));
  },

  /** History of one task: GET /tasks/:taskId/activity */
  async listForTask(req: Request, res: Response) {
    const taskId = parseId(req.params.taskId, "Task");
    res.json(await activityService.list(orgContext(req), { ...res.locals.query, entityType: "task", entityId: taskId }));
  },
};
