import { Router } from "express";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { milestonesController } from "../milestones/milestones.controller.js";
import { createMilestoneSchema } from "../milestones/milestones.schema.js";
import { tasksController } from "../tasks/tasks.controller.js";
import { createTaskSchema, listTasksQuery } from "../tasks/tasks.schema.js";
import { projectsController } from "./projects.controller.js";
import { createProjectSchema, listProjectsQuery, updateProjectSchema } from "./projects.schema.js";

// /api/v1/orgs/:orgId/projects/...
export const projectsRouter = Router({ mergeParams: true });

projectsRouter.get("/", requirePermission("project:read"), validate(listProjectsQuery, "query"), projectsController.list);
projectsRouter.post("/", requirePermission("project:create"), validate(createProjectSchema), projectsController.create);
projectsRouter.get("/:projectId", requirePermission("project:read"), projectsController.get);
projectsRouter.patch("/:projectId", requirePermission("project:update"), validate(updateProjectSchema), projectsController.update);
projectsRouter.delete("/:projectId", requirePermission("project:delete"), projectsController.remove);

projectsRouter.get("/:projectId/milestones", requirePermission("project:read"), milestonesController.listByProject);
projectsRouter.post("/:projectId/milestones", requirePermission("milestone:manage"), validate(createMilestoneSchema), milestonesController.create);

projectsRouter.get("/:projectId/tasks", requirePermission("task:read"), validate(listTasksQuery, "query"), tasksController.list);
projectsRouter.post("/:projectId/tasks", requirePermission("task:create"), validate(createTaskSchema), tasksController.create);
