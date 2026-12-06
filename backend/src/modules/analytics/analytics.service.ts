// Express owns the data; FastAPI only computes. We load this organization's tasks,
// send them to the analytics service, and return its answer.
import type { OrgContext } from "../../lib/context.js";
import { projectsService } from "../projects/projects.service.js";
import { type TaskSnapshot, analyticsClient } from "./analytics.client.js";
import { analyticsRepository } from "./analytics.repository.js";

type Row = Awaited<ReturnType<typeof analyticsRepository.taskSnapshots>>[number];

const toSnapshot = (t: Row): TaskSnapshot => ({
  id: t.id,
  organization_id: t.organizationId,
  project_id: t.projectId,
  status: t.status,
  assignee_id: t.assigneeId,
  due_date: t.dueDate ? t.dueDate.toISOString().slice(0, 10) : null,
  created_at: t.createdAt.toISOString(),
  completed_at: t.completedAt ? t.completedAt.toISOString() : null,
});

const today = () => new Date().toISOString().slice(0, 10); // UTC date

async function analyse(ctx: OrgContext, rows: Row[], weeks: number, requestId?: string) {
  return analyticsClient.summary(
    { organization_id: ctx.organizationId, as_of: today(), weeks, tasks: rows.map(toSnapshot) },
    requestId,
  );
}

export const analyticsService = {
  async forProject(ctx: OrgContext, projectId: string, weeks: number, requestId?: string) {
    await projectsService.getOrThrow(ctx, projectId); // 404 for another org's project, before any call
    const rows = await analyticsRepository.taskSnapshots(ctx.organizationId, projectId);
    return analyse(ctx, rows, weeks, requestId);
  },

  async forOrganization(ctx: OrgContext, weeks: number, requestId?: string) {
    const rows = await analyticsRepository.taskSnapshots(ctx.organizationId);
    return analyse(ctx, rows, weeks, requestId);
  },
};
