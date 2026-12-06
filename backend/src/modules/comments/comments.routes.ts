import { Router } from "express";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { commentsController } from "./comments.controller.js";
import { commentBodySchema } from "./comments.schema.js";

// /api/v1/orgs/:orgId/comments/:commentId  (list/create live under /tasks/:taskId/comments)
export const commentsRouter = Router({ mergeParams: true });

commentsRouter.patch("/:commentId", requirePermission("comment:write"), validate(commentBodySchema), commentsController.update);
commentsRouter.delete("/:commentId", requirePermission("comment:write"), commentsController.remove);
