// Redis cache for analytics results. The cache is an optimisation only: if Redis is down,
// reads miss and writes are skipped — analytics are then computed live.
import { logger } from "../../lib/logger.js";
import { redis } from "../../lib/redis.js";

const TTL_SECONDS = 15 * 60;

export type Scope = { organizationId: string; projectId?: string; weeks: number };

const key = ({ organizationId, projectId, weeks }: Scope) =>
  `analytics:${organizationId}:${projectId ?? "org"}:w${weeks}`;

export const analyticsCache = {
  async get(scope: Scope): Promise<{ data: unknown; meta: Record<string, unknown> } | null> {
    try {
      const raw = await redis().get(key(scope));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  async set(scope: Scope, value: { data: unknown; meta: unknown }) {
    const stored = { data: value.data, meta: { ...(value.meta as object), cachedAt: new Date().toISOString() } };
    await redis().set(key(scope), JSON.stringify(stored), "EX", TTL_SECONDS).catch(() => undefined);
  },

  /** Drop the project's and the organization's cached results (all `weeks` variants). */
  invalidate(organizationId: string, projectId: string) {
    const client = redis();
    Promise.all(
      [`analytics:${organizationId}:${projectId}:*`, `analytics:${organizationId}:org:*`].map(async (pattern) => {
        const keys = await client.keys(pattern); // few keys per org; KEYS is fine at this scale
        if (keys.length) await client.del(...keys);
      }),
    ).catch((err: Error) => logger.warn({ err: err.message }, "Analytics cache invalidation skipped"));
  },
};
