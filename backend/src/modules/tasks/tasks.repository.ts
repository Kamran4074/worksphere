import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { ListTasksQuery } from "./tasks.schema.js";

type Tx = Prisma.TransactionClient;

const userSummary = { select: { id: true, name: true } } as const;

/** What a task looks like in API responses. */
export const taskDetailInclude = {
  assignee: userSummary,
  createdBy: userSummary,
  milestone: { select: { id: true, title: true } },
  subtasks: {
    select: { id: true, title: true, status: true, assigneeId: true, version: true },
    orderBy: { createdAt: "asc" },
  },
  _count: { select: { comments: true } },
} satisfies Prisma.TaskInclude;

export const tasksRepository = {
  list(projectId: string, query: ListTasksQuery, skip: number, take: number) {
    const where: Prisma.TaskWhereInput = {
      projectId,
      parentTaskId: query.parentTaskId ?? null,
      ...(query.status && { status: query.status }),
      ...(query.priority && { priority: query.priority }),
      ...(query.assigneeId && { assigneeId: query.assigneeId }),
      ...(query.milestoneId && { milestoneId: query.milestoneId }),
      ...(query.q && { title: { contains: query.q, mode: "insensitive" } }),
    };
    const orderBy: Prisma.TaskOrderByWithRelationInput[] =
      query.sort === "dueDate"
        ? [{ dueDate: { sort: query.order, nulls: "last" } }, { createdAt: "desc" }]
        : [{ [query.sort]: query.order }, { createdAt: "desc" }];

    return prisma.$transaction([
      prisma.task.findMany({
        where,
        skip,
        take,
        orderBy,
        // Related data loaded in the same query — no N+1.
        include: { assignee: userSummary, _count: { select: { subtasks: true, comments: true } } },
      }),
      prisma.task.count({ where }),
    ]);
  },

  findById(organizationId: string, id: string, tx: Tx = prisma) {
    return tx.task.findFirst({ where: { id, organizationId } });
  },

  findDetail(organizationId: string, id: string, tx: Tx = prisma) {
    return tx.task.findFirst({ where: { id, organizationId }, include: taskDetailInclude });
  },

  create(data: Prisma.TaskUncheckedCreateInput, tx: Tx) {
    return tx.task.create({ data, include: taskDetailInclude });
  },

  /**
   * Optimistic-locking update: only succeeds if the row still has the version the client read.
   * Returns false when someone else updated the task first.
   */
  async updateIfVersion(organizationId: string, id: string, version: number, data: Prisma.TaskUncheckedUpdateManyInput, tx: Tx) {
    const result = await tx.task.updateMany({
      where: { id, organizationId, version },
      data: { ...data, version: { increment: 1 } },
    });
    return result.count === 1;
  },

  delete(id: string, tx: Tx) {
    return tx.task.delete({ where: { id } });
  },

  /** Is this user an active, non-auditor member of the organization (i.e. can be assigned work)? */
  findAssignableMember(organizationId: string, userId: string, tx: Tx = prisma) {
    return tx.membership.findFirst({
      where: { organizationId, userId, role: { in: ["OWNER", "PROJECT_MANAGER", "MEMBER"] } },
    });
  },
};
