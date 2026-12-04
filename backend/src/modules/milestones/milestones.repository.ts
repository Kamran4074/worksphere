import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

type Tx = Prisma.TransactionClient;

export const milestonesRepository = {
  listByProject(projectId: string) {
    return prisma.milestone.findMany({
      where: { projectId },
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      include: { _count: { select: { tasks: true } } },
    });
  },

  findById(organizationId: string, id: string, tx: Tx = prisma) {
    return tx.milestone.findFirst({ where: { id, organizationId } });
  },

  create(data: Prisma.MilestoneUncheckedCreateInput, tx: Tx) {
    return tx.milestone.create({ data });
  },

  update(id: string, data: Prisma.MilestoneUncheckedUpdateInput, tx: Tx) {
    return tx.milestone.update({ where: { id }, data });
  },

  delete(id: string, tx: Tx) {
    return tx.milestone.delete({ where: { id } });
  },
};
