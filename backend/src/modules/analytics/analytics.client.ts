// HTTP client for the FastAPI analytics service. The only place Express talks to it.
// Every call has a timeout; every failure becomes a clear 502/503 for the user, never a hang or a stack trace.
import { env } from "../../config/env.js";
import { badGateway, serviceUnavailable } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";

export interface TaskSnapshot {
  id: string;
  organization_id: string;
  project_id: string;
  status: string;
  assignee_id: string | null;
  due_date: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface AnalyticsRequest {
  organization_id: string;
  as_of: string;
  tasks: TaskSnapshot[];
  weeks?: number;
}

export const analyticsClient = {
  /** POST /v1/analytics/summary — project health, workload, cycle time and delivery in one call. */
  async summary(body: AnalyticsRequest, requestId?: string): Promise<{ data: unknown; meta: unknown }> {
    if (!env.ANALYTICS_API_KEY) throw serviceUnavailable("Analytics is not configured");

    let res: Response;
    try {
      res = await fetch(`${env.ANALYTICS_URL}/v1/analytics/summary`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": env.ANALYTICS_API_KEY,
          ...(requestId && { "X-Request-Id": requestId }), // follow one request across both services' logs
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(env.ANALYTICS_TIMEOUT_MS),
      });
    } catch (err) {
      const reason = err instanceof Error && err.name === "TimeoutError" ? "timeout" : "unreachable";
      logger.warn({ reason, requestId }, "Analytics service call failed");
      throw serviceUnavailable("Analytics is temporarily unavailable. Please try again shortly.");
    }

    if (res.ok) return (await res.json()) as { data: unknown; meta: unknown };

    // Log what the service said; the user only gets a generic message.
    const detail = await res.text().catch(() => "");
    logger.error({ status: res.status, detail: detail.slice(0, 500), requestId }, "Analytics service returned an error");
    if (res.status >= 500) throw serviceUnavailable("Analytics is temporarily unavailable. Please try again shortly.");
    throw badGateway("Analytics request failed");
  },
};
