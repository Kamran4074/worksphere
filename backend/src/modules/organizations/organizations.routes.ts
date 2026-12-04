import { Router } from "express";
import { paginationQuery } from "../../lib/pagination.js";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { organizationsController } from "./organizations.controller.js";
import { updateMemberRoleSchema, updateOrganizationSchema } from "./organizations.schema.js";

// /api/v1/orgs/:orgId and /api/v1/orgs/:orgId/members/...
// authenticate + requireMembership already ran (see app.ts).
export const organizationsRouter = Router({ mergeParams: true });

organizationsRouter.get("/", requirePermission("organization:read"), organizationsController.get);
organizationsRouter.patch("/", requirePermission("organization:update"), validate(updateOrganizationSchema), organizationsController.update);

organizationsRouter.get("/members", requirePermission("member:read"), validate(paginationQuery, "query"), organizationsController.listMembers);
organizationsRouter.patch(
  "/members/:membershipId",
  requirePermission("member:manage"),
  validate(updateMemberRoleSchema),
  organizationsController.changeRole,
);
organizationsRouter.delete("/members/:membershipId", requirePermission("member:manage"), organizationsController.removeMember);
