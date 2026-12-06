import { Router } from "express";
import { paginationQuery } from "../../lib/pagination.js";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { activityController } from "../activity/activity.controller.js";
import { attachmentsController } from "../attachments/attachments.controller.js";
import { createAttachmentSchema } from "../attachments/attachments.schema.js";
import { commentsController } from "../comments/comments.controller.js";
import { commentBodySchema } from "../comments/comments.schema.js";
import { tasksController } from "./tasks.controller.js";
import { updateTaskSchema } from "./tasks.schema.js";

// /api/v1/orgs/:orgId/tasks/...  (list/create live under /projects/:projectId/tasks)
export const tasksRouter = Router({ mergeParams: true });

tasksRouter.get("/:taskId", requirePermission("task:read"), tasksController.get);
// Members may update; the service additionally checks they are the assignee or creator.
tasksRouter.patch("/:taskId", requirePermission("task:update"), validate(updateTaskSchema), tasksController.update);
tasksRouter.delete("/:taskId", requirePermission("task:delete"), tasksController.remove);

tasksRouter.get("/:taskId/comments", requirePermission("comment:read"), validate(paginationQuery, "query"), commentsController.list);
tasksRouter.post("/:taskId/comments", requirePermission("comment:write"), validate(commentBodySchema), commentsController.create);
tasksRouter.get("/:taskId/attachments", requirePermission("attachment:read"), attachmentsController.list);
tasksRouter.post("/:taskId/attachments", requirePermission("attachment:write"), validate(createAttachmentSchema), attachmentsController.create);

tasksRouter.get("/:taskId/activity", requirePermission("activity:read"), validate(paginationQuery, "query"), activityController.listForTask);
