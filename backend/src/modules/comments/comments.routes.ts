import { Router } from "express";
import { CONTRIBUTORS } from "../../lib/roles.js";
import { requireRole } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { commentsController } from "./comments.controller.js";
import { commentBodySchema } from "./comments.schema.js";

// /api/v1/orgs/:orgId/comments/:commentId  (list/create live under /tasks/:taskId/comments)
export const commentsRouter = Router({ mergeParams: true });

commentsRouter.patch("/:commentId", requireRole(...CONTRIBUTORS), validate(commentBodySchema), commentsController.update);
commentsRouter.delete("/:commentId", requireRole(...CONTRIBUTORS), commentsController.remove);
