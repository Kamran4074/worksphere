import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

type Tx = Prisma.TransactionClient;

const detailInclude = {
  members: {
    select: { createdAt: true, user: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.TeamInclude;

export const teamsRepository = {
  list(organizationId: string) {
    return prisma.team.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      include: { _count: { select: { members: true } } },
    });
  },

  findById(organizationId: string, id: string, tx: Tx = prisma) {
    return tx.team.findFirst({ where: { id, organizationId } });
  },

  findDetail(organizationId: string, id: string) {
    return prisma.team.findFirst({ where: { id, organizationId }, include: detailInclude });
  },

  create(data: Prisma.TeamUncheckedCreateInput, tx: Tx) {
    return tx.team.create({ data });
  },

  update(id: string, data: Prisma.TeamUncheckedUpdateInput, tx: Tx) {
    return tx.team.update({ where: { id }, data });
  },

  delete(id: string, tx: Tx) {
    return tx.team.delete({ where: { id } });
  },

  findMembership(organizationId: string, userId: string, tx: Tx = prisma) {
    return tx.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } });
  },

  addMember(teamId: string, userId: string, tx: Tx) {
    return tx.teamMember.create({ data: { teamId, userId } });
  },

  async removeMember(teamId: string, userId: string, tx: Tx) {
    const result = await tx.teamMember.deleteMany({ where: { teamId, userId } });
    return result.count === 1;
  },
};
