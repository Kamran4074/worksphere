import type { Request } from "express";
import type { MembershipRole } from "../generated/prisma/enums.js";

/** Who is acting, and in which organization. Passed from controllers to services. */
export interface OrgContext {
  organizationId: string;
  userId: string;
  role: MembershipRole;
}

/** Builds the context from what `authenticate` + `requireMembership` attached to the request. */
export function orgContext(req: Request): OrgContext {
  if (!req.user || !req.membership) throw new Error("orgContext used outside an organization route");
  return { organizationId: req.membership.organizationId, userId: req.user.id, role: req.membership.role };
}
