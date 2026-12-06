import { Router } from "express";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { activityController } from "./activity.controller.js";
import { listActivityQuery } from "./activity.schema.js";

// GET /api/v1/orgs/:orgId/activity — every member (incl. auditors) can read the history of their org.
export const activityRouter = Router({ mergeParams: true });

activityRouter.get("/", requirePermission("activity:read"), validate(listActivityQuery, "query"), activityController.list);
