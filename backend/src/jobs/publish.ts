// Called by services AFTER their transaction commits. Turns one activity row into side effects:
// a real-time event for open screens, a notification job, and an analytics refresh.
// Nothing here can fail the request: the change is already saved.
import type { ActivityLog } from "../generated/prisma/client.js";
import { analyticsCache } from "../modules/analytics/analytics.cache.js";
import { realtime } from "../realtime/socket.js";
import { enqueueActivity, enqueueAnalyticsRefresh } from "./queues.js";

export interface ActivityTarget {
  projectId: string;
  taskId: string;
  version?: number;
}

export function publishActivity(activity: ActivityLog, target: ActivityTarget) {
  realtime.toProject(target.projectId, "activity", {
    action: activity.action, // e.g. "task.status_changed", "comment.created"
    taskId: target.taskId,
    projectId: target.projectId,
    version: target.version ?? null,
    actorId: activity.actorId,
    at: activity.createdAt.toISOString(),
  });
  enqueueActivity(activity.id);
  analyticsCache.invalidate(activity.organizationId, target.projectId);
  enqueueAnalyticsRefresh(activity.organizationId, target.projectId);
}
