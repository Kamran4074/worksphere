import { Router } from "express";
import { paginationQuery } from "../../lib/pagination.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireMembership, requireRole } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { organizationsController } from "./organizations.controller.js";

// mergeParams lets these routes read :orgId from the parent path (/api/v1/orgs/:orgId).
export const organizationsRouter = Router({ mergeParams: true });

// Every /orgs/:orgId/... route: logged in + member of THIS organization.
organizationsRouter.use(authenticate, requireMembership);

organizationsRouter.get(
  "/members",
  requireRole("OWNER", "PROJECT_MANAGER"),
  validate(paginationQuery, "query"),
  organizationsController.listMembers,
);
