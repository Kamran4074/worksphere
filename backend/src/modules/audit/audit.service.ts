// Security audit trail. Two ways to record:
//  - audit.record(entry, tx)  inside a business transaction (e.g. a role change) → saved atomically with it;
//  - audit.fromRequest(req, entry)  for request-level events (login failed, access denied) → best effort:
//    a failure to write the audit row is logged but never breaks the user's request.
import type { Request } from "express";
import type { Prisma } from "../../generated/prisma/client.js";
import { logger } from "../../lib/logger.js";
import { type Pagination, pageMeta, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";

type Tx = Prisma.TransactionClient;

export type AuditAction =
  | "auth.login_succeeded"
  | "auth.login_failed"
  | "auth.logout"
  | "auth.logout_all"
  | "auth.refresh_reuse_detected"
  | "auth.registered"
  | "access.denied_not_member"
  | "access.denied_permission"
  | "membership.role_changed"
  | "membership.removed"
  | "invitation.created"
  | "invitation.revoked"
  | "invitation.accepted";

export interface AuditEntry {
  action: AuditAction;
  organizationId?: string | null;
  actorId?: string | null;
  targetType?: string;
  targetId?: string;
  ip?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
}

function toData(entry: AuditEntry): Prisma.AuditEventUncheckedCreateInput {
  return {
    action: entry.action,
    organizationId: entry.organizationId ?? null,
    actorId: entry.actorId ?? null,
    targetType: entry.targetType,
    targetId: entry.targetId,
    ip: entry.ip,
    userAgent: entry.userAgent?.slice(0, 300),
    metadata: entry.metadata as Prisma.InputJsonValue | undefined,
  };
}

export const audit = {
  record(entry: AuditEntry, tx: Tx = prisma) {
    return tx.auditEvent.create({ data: toData(entry) });
  },

  async fromRequest(req: Request, entry: AuditEntry) {
    try {
      await prisma.auditEvent.create({
        data: toData({ actorId: req.user?.id, ip: req.ip, userAgent: req.header("user-agent"), ...entry }),
      });
    } catch (err) {
      logger.error({ err, requestId: req.requestId, action: entry.action }, "Failed to write audit event");
    }
  },

  /** Audit events of one organization, newest first (owners and auditors). */
  async listForOrganization(organizationId: string, pagination: Pagination & { action?: string }) {
    const { skip, take } = toSkipTake(pagination);
    const where: Prisma.AuditEventWhereInput = {
      organizationId,
      ...(pagination.action && { action: pagination.action }),
    };
    const [data, total] = await prisma.$transaction([
      prisma.auditEvent.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          action: true,
          targetType: true,
          targetId: true,
          ip: true,
          metadata: true,
          createdAt: true,
          actor: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.auditEvent.count({ where }),
    ]);
    return { data, meta: pageMeta(pagination, total) };
  },
};
