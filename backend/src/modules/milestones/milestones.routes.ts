import { Router } from "express";
import { MANAGERS } from "../../lib/roles.js";
import { requireRole } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { milestonesController } from "./milestones.controller.js";
import { updateMilestoneSchema } from "./milestones.schema.js";

// /api/v1/orgs/:orgId/milestones/:milestoneId  (list/create live under /projects/:projectId/milestones)
export const milestonesRouter = Router({ mergeParams: true });

milestonesRouter.patch("/:milestoneId", requireRole(...MANAGERS), validate(updateMilestoneSchema), milestonesController.update);
milestonesRouter.delete("/:milestoneId", requireRole(...MANAGERS), milestonesController.remove);
