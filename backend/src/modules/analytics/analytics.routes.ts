import { Router } from "express";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { analyticsController } from "./analytics.controller.js";
import { analyticsQuery } from "./analytics.schema.js";

// GET /api/v1/orgs/:orgId/analytics                       — whole organization
// GET /api/v1/orgs/:orgId/analytics/projects/:projectId   — one project
export const analyticsRouter = Router({ mergeParams: true });

analyticsRouter.get("/", requirePermission("analytics:read"), validate(analyticsQuery, "query"), analyticsController.organization);
analyticsRouter.get(
  "/projects/:projectId",
  requirePermission("analytics:read"),
  validate(analyticsQuery, "query"),
  analyticsController.project,
);
