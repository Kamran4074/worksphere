import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

type Tx = Prisma.TransactionClient;

const include = { author: { select: { id: true, name: true } } } as const;

export const commentsRepository = {
  listByTask(taskId: string, skip: number, take: number) {
    const where = { taskId };
    return prisma.$transaction([
      prisma.comment.findMany({ where, skip, take, orderBy: { createdAt: "asc" }, include }),
      prisma.comment.count({ where }),
    ]);
  },

  findById(organizationId: string, id: string, tx: Tx = prisma) {
    return tx.comment.findFirst({ where: { id, organizationId } });
  },

  create(data: Prisma.CommentUncheckedCreateInput, tx: Tx) {
    return tx.comment.create({ data, include });
  },

  update(id: string, body: string, tx: Tx) {
    return tx.comment.update({ where: { id }, data: { body }, include });
  },

  delete(id: string, tx: Tx) {
    return tx.comment.delete({ where: { id } });
  },
};
