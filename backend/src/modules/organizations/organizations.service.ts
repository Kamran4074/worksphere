import type { MembershipRole } from "../../generated/prisma/enums.js";
import { recordActivity } from "../../lib/activity.js";
import type { OrgContext } from "../../lib/context.js";
import { AppError, notFound } from "../../lib/errors.js";
import { type Pagination, pageMeta, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { realtime } from "../../realtime/socket.js";
import { audit } from "../audit/audit.service.js";
import { organizationsRepository } from "./organizations.repository.js";
import type { UpdateOrganizationInput } from "./organizations.schema.js";

const lastOwnerError = () =>
  new AppError(409, "CONFLICT", "An organization must keep at least one owner. Promote someone else first.");

export const organizationsService = {
  async get(ctx: OrgContext) {
    const org = await organizationsRepository.findById(ctx.organizationId);
    if (!org) throw notFound("Organization not found");
    const { _count, ...rest } = org;
    return { ...rest, memberCount: _count.memberships, projectCount: _count.projects, myRole: ctx.role };
  },

  update(ctx: OrgContext, input: UpdateOrganizationInput) {
    return prisma.$transaction(async (tx) => {
      const before = await organizationsRepository.findById(ctx.organizationId, tx);
      if (!before) throw notFound("Organization not found");
      const updated = await organizationsRepository.update(ctx.organizationId, input, tx);
      await recordActivity(tx, ctx, {
        entityType: "organization",
        entityId: ctx.organizationId,
        action: "organization.updated",
        changes: { name: { from: before.name, to: updated.name } },
      });
      return updated;
    });
  },

  async listMembers(organizationId: string, pagination: Pagination) {
    const { skip, take } = toSkipTake(pagination);
    const [members, total] = await organizationsRepository.listMembers(organizationId, skip, take);
    return {
      data: members.map((m) => ({
        membershipId: m.id,
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        joinedAt: m.createdAt,
      })),
      meta: pageMeta(pagination, total),
    };
  },

  changeRole(ctx: OrgContext, membershipId: string, role: MembershipRole) {
    return prisma.$transaction(async (tx) => {
      await organizationsRepository.lock(ctx.organizationId, tx);
      const membership = await organizationsRepository.findMembership(ctx.organizationId, membershipId, tx);
      if (!membership) throw notFound("Member not found");
      if (membership.role === role) return membership;

      if (membership.role === "OWNER" && (await organizationsRepository.countOwners(ctx.organizationId, tx)) <= 1) {
        throw lastOwnerError();
      }

      const updated = await organizationsRepository.updateMemberRole(membership.id, role, tx);
      await recordActivity(tx, ctx, {
        entityType: "membership",
        entityId: membership.id,
        action: "membership.role_changed",
        changes: { userId: membership.userId, role: { from: membership.role, to: role } },
      });
      await audit.record(
        {
          action: "membership.role_changed",
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          targetType: "user",
          targetId: membership.userId,
          metadata: { from: membership.role, to: role },
        },
        tx,
      );
      return updated;
    });
  },

  async removeMember(ctx: OrgContext, membershipId: string) {
    const removedUserId = await prisma.$transaction(async (tx) => {
      await organizationsRepository.lock(ctx.organizationId, tx);
      const membership = await organizationsRepository.findMembership(ctx.organizationId, membershipId, tx);
      if (!membership) throw notFound("Member not found");

      if (membership.role === "OWNER" && (await organizationsRepository.countOwners(ctx.organizationId, tx)) <= 1) {
        throw lastOwnerError();
      }

      await organizationsRepository.removeMember(ctx.organizationId, membership.id, membership.userId, tx);
      await recordActivity(tx, ctx, {
        entityType: "membership",
        entityId: membership.id,
        action: "membership.removed",
        changes: { userId: membership.userId, role: membership.role },
      });
      await audit.record(
        {
          action: "membership.removed",
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          targetType: "user",
          targetId: membership.userId,
          metadata: { role: membership.role },
        },
        tx,
      );
      return membership.userId;
    });
    // Drop the removed user's live connections so they stop receiving this organization's events.
    realtime.disconnectUser(removedUserId);
  },
};
