import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { ListProjectsQuery } from "./projects.schema.js";

type Tx = Prisma.TransactionClient;

export const projectsRepository = {
  list(organizationId: string, query: ListProjectsQuery, skip: number, take: number) {
    const where: Prisma.ProjectWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      ...(query.q && { name: { contains: query.q, mode: "insensitive" } }),
    };
    return prisma.$transaction([
      prisma.project.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { tasks: true, milestones: true } } },
      }),
      prisma.project.count({ where }),
    ]);
  },

  /** The organizationId condition is the tenant boundary: another org's project is "not found". */
  findById(organizationId: string, id: string, tx: Tx = prisma) {
    return tx.project.findFirst({ where: { id, organizationId } });
  },

  /** Task counts per status, for the project detail view (one grouped query, no N+1). */
  taskStatusCounts(projectId: string) {
    return prisma.task.groupBy({ by: ["status"], where: { projectId, parentTaskId: null }, _count: true });
  },

  create(data: Prisma.ProjectUncheckedCreateInput, tx: Tx) {
    return tx.project.create({ data });
  },

  update(id: string, data: Prisma.ProjectUncheckedUpdateInput, tx: Tx) {
    return tx.project.update({ where: { id }, data });
  },

  delete(id: string, tx: Tx) {
    return tx.project.delete({ where: { id } });
  },
};
