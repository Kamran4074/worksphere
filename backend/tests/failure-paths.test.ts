// What happens when things go wrong: the API must answer safely, without leaking internals.
import request from "supertest";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { authRepository } from "../src/modules/auth/auth.repository.js";
import { app } from "./helpers.js";

afterEach(() => vi.restoreAllMocks());
afterAll(() => prisma.$disconnect());

describe("health endpoints", () => {
  it("GET /health is always ok", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("GET /ready reports ready when the database is reachable", async () => {
    const res = await request(app).get("/ready");
    expect(res.status).toBe(200);
    expect(res.body.checks.database).toBe("ok");
  });

  it("GET /ready returns 503 when the database is down", async () => {
    vi.spyOn(prisma, "$queryRaw").mockRejectedValueOnce(new Error("connect ECONNREFUSED 127.0.0.1:5432"));

    const res = await request(app).get("/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks.database).toBe("down");
    expect(JSON.stringify(res.body)).not.toContain("ECONNREFUSED");
  });

  it("GET /ready reports 'degraded' (200) when only Redis is down: the API still works without jobs/cache", async () => {
    const redisModule = await import("../src/lib/redis.js");
    await redisModule.pingRedis(); // make sure the shared connection is up, then simulate a failure
    vi.spyOn(redisModule.redis(), "ping").mockRejectedValueOnce(new Error("Connection is closed."));

    const res = await request(app).get("/ready");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "degraded", checks: { database: "ok", redis: "down" } });
  });
});

describe("unexpected errors", () => {
  it("returns a generic 500 without stack trace or internal message", async () => {
    vi.spyOn(authRepository, "findUserByEmail").mockRejectedValueOnce(
      new Error("relation users does not exist at /srv/app/secret/path.ts:42"),
    );

    const res = await request(app).post("/api/v1/auth/login").send({ email: "a@b.test", password: "whatever" });

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(res.body.error.requestId).toBeTruthy();
    const body = JSON.stringify(res.body);
    expect(body).not.toContain("relation users");
    expect(body).not.toContain("stack");
  });

  it("unknown routes return the standard 404 format", async () => {
    const res = await request(app).get("/api/v1/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("echoes a provided X-Request-Id for log correlation", async () => {
    const res = await request(app).get("/health").set("X-Request-Id", "demo-123");
    expect(res.headers["x-request-id"]).toBe("demo-123");
  });
});
