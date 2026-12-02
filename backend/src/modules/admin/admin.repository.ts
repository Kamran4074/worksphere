import { prisma } from "../../lib/prisma.js";

export const adminRepository = {
  /** All organizations with their member count, newest first. Count + page run in one transaction. */
  listOrganizations(skip: number, take: number) {
    return prisma.$transaction([
      prisma.organization.findMany({
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: { id: true, name: true, slug: true, createdAt: true, _count: { select: { memberships: true } } },
      }),
      prisma.organization.count(),
    ]);
  },
};
