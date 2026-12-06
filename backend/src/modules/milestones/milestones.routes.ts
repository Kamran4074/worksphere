import { Router } from "express";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { milestonesController } from "./milestones.controller.js";
import { updateMilestoneSchema } from "./milestones.schema.js";

// /api/v1/orgs/:orgId/milestones/:milestoneId  (list/create live under /projects/:projectId/milestones)
export const milestonesRouter = Router({ mergeParams: true });

milestonesRouter.patch("/:milestoneId", requirePermission("milestone:manage"), validate(updateMilestoneSchema), milestonesController.update);
milestonesRouter.delete("/:milestoneId", requirePermission("milestone:manage"), milestonesController.remove);
