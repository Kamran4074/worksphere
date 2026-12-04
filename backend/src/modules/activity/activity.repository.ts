import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { ListActivityQuery } from "./activity.schema.js";

export const activityRepository = {
  list(organizationId: string, query: ListActivityQuery, skip: number, take: number) {
    const where: Prisma.ActivityLogWhereInput = {
      organizationId,
      ...(query.entityType && { entityType: query.entityType }),
      ...(query.entityId && { entityId: query.entityId }),
      ...(query.actorId && { actorId: query.actorId }),
    };
    return prisma.$transaction([
      prisma.activityLog.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: { actor: { select: { id: true, name: true } } },
      }),
      prisma.activityLog.count({ where }),
    ]);
  },
};
