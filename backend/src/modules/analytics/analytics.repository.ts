import { prisma } from "../../lib/prisma.js";

/** Upper bound per request; matches the analytics service's default ANALYTICS_MAX_TASKS. */
export const MAX_ANALYTICS_TASKS = 50_000;

export const analyticsRepository = {
  /** Top-level tasks of one organization (optionally one project). Only the fields analytics needs. */
  taskSnapshots(organizationId: string, projectId?: string) {
    return prisma.task.findMany({
      where: { organizationId, parentTaskId: null, ...(projectId && { projectId }) },
      select: {
        id: true,
        organizationId: true,
        projectId: true,
        status: true,
        assigneeId: true,
        dueDate: true,
        createdAt: true,
        completedAt: true,
      },
      orderBy: { createdAt: "asc" },
      take: MAX_ANALYTICS_TASKS,
    });
  },
};
