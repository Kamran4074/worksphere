import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import { commentsService } from "./comments.service.js";

export const commentsController = {
  async list(req: Request, res: Response) {
    res.json(await commentsService.list(orgContext(req), parseId(req.params.taskId, "Task"), res.locals.query));
  },

  async create(req: Request, res: Response) {
    const comment = await commentsService.create(orgContext(req), parseId(req.params.taskId, "Task"), res.locals.body.body);
    res.status(201).json({ data: comment });
  },

  async update(req: Request, res: Response) {
    const comment = await commentsService.update(orgContext(req), parseId(req.params.commentId, "Comment"), res.locals.body.body);
    res.json({ data: comment });
  },

  async remove(req: Request, res: Response) {
    await commentsService.remove(orgContext(req), parseId(req.params.commentId, "Comment"));
    res.status(204).end();
  },
};
