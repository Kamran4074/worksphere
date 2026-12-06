// Express owns the data; FastAPI only computes. We load this organization's tasks,
// send them to the analytics service, and return its answer (cached in Redis for 15 minutes).
import type { OrgContext } from "../../lib/context.js";
import { projectsService } from "../projects/projects.service.js";
import { type Scope, analyticsCache } from "./analytics.cache.js";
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

/** Loads the tasks, calls the analytics service and stores the result. Also used by the refresh job. */
export async function computeAnalytics(scope: Scope, requestId?: string) {
  const rows = await analyticsRepository.taskSnapshots(scope.organizationId, scope.projectId);
  const result = await analyticsClient.summary(
    { organization_id: scope.organizationId, as_of: today(), weeks: scope.weeks, tasks: rows.map(toSnapshot) },
    requestId,
  );
  await analyticsCache.set(scope, result);
  return result;
}

async function cachedOrCompute(scope: Scope, requestId?: string) {
  const cached = await analyticsCache.get(scope);
  if (cached) return { data: cached.data, meta: { ...cached.meta, cached: true } };
  const fresh = await computeAnalytics(scope, requestId);
  return { data: fresh.data, meta: { ...(fresh.meta as object), cached: false } };
}

export const analyticsService = {
  async forProject(ctx: OrgContext, projectId: string, weeks: number, requestId?: string) {
    await projectsService.getOrThrow(ctx, projectId); // 404 for another org's project, before anything else
    return cachedOrCompute({ organizationId: ctx.organizationId, projectId, weeks }, requestId);
  },

  forOrganization(ctx: OrgContext, weeks: number, requestId?: string) {
    return cachedOrCompute({ organizationId: ctx.organizationId, weeks }, requestId);
  },
};
