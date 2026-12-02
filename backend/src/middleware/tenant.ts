import type { RequestHandler } from "express";
import { z } from "zod";
import type { MembershipRole } from "../generated/prisma/enums.js";
import { forbidden, notFound } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";

const orgIdSchema = z.uuid();

/**
 * Tenant check for every route under /orgs/:orgId.
 * The caller must be a member of that organization. If not, we answer 404 (not 403)
 * so outsiders cannot even learn whether the organization exists.
 */
export const requireMembership: RequestHandler = async (req, _res, next) => {
  const orgId = orgIdSchema.safeParse(req.params.orgId);
  if (!orgId.success || !req.user) return next(notFound("Organization not found"));

  const membership = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId: req.user.id, organizationId: orgId.data } },
    select: { id: true, organizationId: true, role: true },
  });
  if (!membership) return next(notFound("Organization not found"));

  req.membership = membership;
  next();
};

/** Role check inside an organization. Must run after `requireMembership`. */
export const requireRole =
  (...allowed: MembershipRole[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.membership || !allowed.includes(req.membership.role)) return next(forbidden());
    next();
  };
