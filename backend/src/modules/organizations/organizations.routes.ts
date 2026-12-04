import { Router } from "express";
import { paginationQuery } from "../../lib/pagination.js";
import { MANAGERS } from "../../lib/roles.js";
import { requireRole } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { organizationsController } from "./organizations.controller.js";
import { updateMemberRoleSchema, updateOrganizationSchema } from "./organizations.schema.js";

// /api/v1/orgs/:orgId and /api/v1/orgs/:orgId/members/...
// authenticate + requireMembership already ran (see app.ts).
export const organizationsRouter = Router({ mergeParams: true });

organizationsRouter.get("/", organizationsController.get);
organizationsRouter.patch("/", requireRole("OWNER"), validate(updateOrganizationSchema), organizationsController.update);

organizationsRouter.get("/members", requireRole(...MANAGERS), validate(paginationQuery, "query"), organizationsController.listMembers);
organizationsRouter.patch(
  "/members/:membershipId",
  requireRole("OWNER"),
  validate(updateMemberRoleSchema),
  organizationsController.changeRole,
);
organizationsRouter.delete("/members/:membershipId", requireRole("OWNER"), organizationsController.removeMember);
