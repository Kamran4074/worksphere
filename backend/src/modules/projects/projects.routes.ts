import { Router } from "express";
import { CONTRIBUTORS, MANAGERS } from "../../lib/roles.js";
import { requireRole } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { milestonesController } from "../milestones/milestones.controller.js";
import { createMilestoneSchema } from "../milestones/milestones.schema.js";
import { tasksController } from "../tasks/tasks.controller.js";
import { createTaskSchema, listTasksQuery } from "../tasks/tasks.schema.js";
import { projectsController } from "./projects.controller.js";
import { createProjectSchema, listProjectsQuery, updateProjectSchema } from "./projects.schema.js";

// /api/v1/orgs/:orgId/projects/...
export const projectsRouter = Router({ mergeParams: true });

projectsRouter.get("/", validate(listProjectsQuery, "query"), projectsController.list);
projectsRouter.post("/", requireRole(...MANAGERS), validate(createProjectSchema), projectsController.create);
projectsRouter.get("/:projectId", projectsController.get);
projectsRouter.patch("/:projectId", requireRole(...MANAGERS), validate(updateProjectSchema), projectsController.update);
projectsRouter.delete("/:projectId", requireRole("OWNER"), projectsController.remove);

projectsRouter.get("/:projectId/milestones", milestonesController.listByProject);
projectsRouter.post("/:projectId/milestones", requireRole(...MANAGERS), validate(createMilestoneSchema), milestonesController.create);

projectsRouter.get("/:projectId/tasks", validate(listTasksQuery, "query"), tasksController.list);
projectsRouter.post("/:projectId/tasks", requireRole(...CONTRIBUTORS), validate(createTaskSchema), tasksController.create);
