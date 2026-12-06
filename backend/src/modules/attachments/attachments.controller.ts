import type { Request, Response } from "express";
import { orgContext } from "../../lib/context.js";
import { parseId } from "../../lib/ids.js";
import { attachmentsService } from "./attachments.service.js";

export const attachmentsController = {
  async list(req: Request, res: Response) {
    res.json({ data: await attachmentsService.list(orgContext(req), parseId(req.params.taskId, "Task")) });
  },

  async create(req: Request, res: Response) {
    res.status(201).json({ data: await attachmentsService.create(orgContext(req), parseId(req.params.taskId, "Task"), res.locals.body) });
  },

  async complete(req: Request, res: Response) {
    res.json({ data: await attachmentsService.complete(orgContext(req), parseId(req.params.attachmentId, "Attachment")) });
  },

  async download(req: Request, res: Response) {
    res.json({ data: await attachmentsService.downloadUrl(orgContext(req), parseId(req.params.attachmentId, "Attachment")) });
  },

  async remove(req: Request, res: Response) {
    await attachmentsService.remove(orgContext(req), parseId(req.params.attachmentId, "Attachment"));
    res.status(204).end();
  },
};
