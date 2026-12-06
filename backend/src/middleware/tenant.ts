import type { RequestHandler } from "express";
import { z } from "zod";
import { forbidden, notFound } from "../lib/errors.js";
import { type Permission, can } from "../lib/permissions.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../modules/audit/audit.service.js";

const orgIdSchema = z.uuid();

/**
 * Tenant check for every route under /orgs/:orgId.
 * The caller must be a member of that organization. If not, we answer 404 (not 403)
 * so outsiders cannot even learn whether the organization exists — and we record the attempt.
 */
export const requireMembership: RequestHandler = async (req, _res, next) => {
  const orgId = orgIdSchema.safeParse(req.params.orgId);
  if (!orgId.success || !req.user) return next(notFound("Organization not found"));

  const membership = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId: req.user.id, organizationId: orgId.data } },
    select: { id: true, organizationId: true, role: true },
  });
  if (!membership) {
    await audit.fromRequest(req, {
      action: "access.denied_not_member",
      // organizationId stays null: the attempted id may not exist; it goes into metadata instead.
      metadata: { attemptedOrganizationId: orgId.data, method: req.method, path: req.originalUrl },
    });
    return next(notFound("Organization not found"));
  }

  req.membership = membership;
  next();
};

/** Permission check inside an organization (see lib/permissions.ts). Must run after `requireMembership`. */
export const requirePermission =
  (permission: Permission): RequestHandler =>
  async (req, _res, next) => {
    if (req.membership && can(req.membership.role, permission)) return next();
    await audit.fromRequest(req, {
      organizationId: req.membership?.organizationId,
      action: "access.denied_permission",
      metadata: { permission, role: req.membership?.role, method: req.method, path: req.originalUrl },
    });
    next(forbidden());
  };
