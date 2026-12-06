// Redis connections. Redis only holds rebuildable data (queues, cache); PostgreSQL is the system of record.
import { once } from "node:events";
import { Redis } from "ioredis";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

/**
 * - "command": for producers and the cache. enableOfflineQueue=false makes calls fail FAST when Redis is down,
 *   so an HTTP request never hangs waiting for Redis.
 * - "worker": for BullMQ workers, which must wait and reconnect (maxRetriesPerRequest=null is required by BullMQ).
 */
export function createRedis(kind: "command" | "worker"): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: kind === "worker" ? null : 1,
    enableOfflineQueue: kind === "worker",
    lazyConnect: false,
  });
  let lastLogged = 0;
  client.on("error", (err) => {
    // Reconnect errors repeat every few hundred ms while Redis is down; log at most every 10 s.
    if (Date.now() - lastLogged > 10_000) {
      lastLogged = Date.now();
      logger.warn({ err: err.message, kind }, "Redis connection error");
    }
  });
  return client;
}

let shared: Redis | undefined;

/** Shared fail-fast connection (cache, readiness check). */
export function redis(): Redis {
  shared ??= createRedis("command");
  return shared;
}

export async function closeRedis() {
  if (shared) {
    const client = shared;
    shared = undefined;
    await client.quit().catch(() => client.disconnect());
  }
}

/** Readiness probe: waits (briefly) for the connection to be ready, then PINGs. Rejects after `timeoutMs`. */
export function pingRedis(timeoutMs = 1000): Promise<void> {
  const client = redis();
  const check = (async () => {
    if (client.status !== "ready") await once(client, "ready"); // just after startup the socket may still be connecting
    await client.ping();
  })();
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), timeoutMs).unref());
  return Promise.race([check, timeout]);
}
