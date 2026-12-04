import { type Request, type Response, Router } from "express";
import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.js";
import { requirePermission } from "../../middleware/tenant.js";
import { validate } from "../../middleware/validate.js";
import { audit } from "./audit.service.js";

const listAuditQuery = paginationQuery.extend({ action: z.string().trim().max(60).optional() });

// GET /api/v1/orgs/:orgId/audit-events — owners and auditors.
export const auditRouter = Router({ mergeParams: true });

auditRouter.get(
  "/",
  requirePermission("audit:read"),
  validate(listAuditQuery, "query"),
  async (req: Request, res: Response) => {
    res.json(await audit.listForOrganization(req.membership!.organizationId, res.locals.query));
  },
);
