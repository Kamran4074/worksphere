import { prisma } from "../../lib/prisma.js";

export const organizationsRepository = {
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
};
