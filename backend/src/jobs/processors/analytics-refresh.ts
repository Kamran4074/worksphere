// Recomputes a project's (and its organization's) analytics after changes, so the next page view is
// served from the cache. If the analytics service is down, the job fails and BullMQ retries with backoff.
import { computeAnalytics } from "../../modules/analytics/analytics.service.js";

export const DEFAULT_WEEKS = 8;

export async function processAnalyticsRefresh(data: { organizationId: string; projectId: string }) {
  await computeAnalytics({ organizationId: data.organizationId, projectId: data.projectId, weeks: DEFAULT_WEEKS });
  await computeAnalytics({ organizationId: data.organizationId, weeks: DEFAULT_WEEKS });
  return { refreshed: data.projectId };
}
