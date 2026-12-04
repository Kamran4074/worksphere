import type { Prisma } from "../../generated/prisma/client.js";
import type { MembershipRole } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";

type Tx = Prisma.TransactionClient;

export const organizationsRepository = {
  findById(id: string, tx: Tx = prisma) {
    return tx.organization.findUnique({
      where: { id },
      select: { id: true, name: true, slug: true, createdAt: true, _count: { select: { memberships: true, projects: true } } },
    });
  },

  update(id: string, data: Prisma.OrganizationUpdateInput, tx: Tx) {
    return tx.organization.update({ where: { id }, data });
  },

  /**
   * Locks the organization row until the transaction ends. Used so that two owners changing
   * roles at the same moment cannot both pass the "keep at least one owner" check.
   */
  async lock(id: string, tx: Tx) {
    await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${id}::uuid FOR UPDATE`;
  },

  /** Members of ONE organization. The organizationId filter is the tenant boundary. */
  listMembers(organizationId: string, skip: number, take: number) {
    const where = { organizationId };
    return prisma.$transaction([
      prisma.membership.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          role: true,
          createdAt: true,
          user: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.membership.count({ where }),
    ]);
  },

  findMembership(organizationId: string, membershipId: string, tx: Tx = prisma) {
    return tx.membership.findFirst({ where: { id: membershipId, organizationId } });
  },

  countOwners(organizationId: string, tx: Tx) {
    return tx.membership.count({ where: { organizationId, role: "OWNER" } });
  },

  updateMemberRole(membershipId: string, role: MembershipRole, tx: Tx) {
    return tx.membership.update({ where: { id: membershipId }, data: { role } });
  },

  /** Removing a member also removes them from the org's teams and unassigns their open tasks. */
  async removeMember(organizationId: string, membershipId: string, userId: string, tx: Tx) {
    await tx.teamMember.deleteMany({ where: { userId, team: { organizationId } } });
    await tx.task.updateMany({
      where: { organizationId, assigneeId: userId, status: { not: "DONE" } },
      data: { assigneeId: null, version: { increment: 1 } },
    });
    await tx.membership.delete({ where: { id: membershipId } });
  },
};
