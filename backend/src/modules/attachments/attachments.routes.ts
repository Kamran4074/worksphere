import { Router } from "express";
import { requirePermission } from "../../middleware/tenant.js";
import { attachmentsController } from "./attachments.controller.js";

// /api/v1/orgs/:orgId/attachments/:attachmentId  (list/create live under /tasks/:taskId/attachments)
export const attachmentsRouter = Router({ mergeParams: true });

attachmentsRouter.post("/:attachmentId/complete", requirePermission("attachment:write"), attachmentsController.complete);
attachmentsRouter.get("/:attachmentId/download", requirePermission("attachment:read"), attachmentsController.download);
attachmentsRouter.delete("/:attachmentId", requirePermission("attachment:write"), attachmentsController.remove);
