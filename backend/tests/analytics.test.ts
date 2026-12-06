// Assessment 06: Express → FastAPI analytics. A fake analytics service runs on ANALYTICS_URL
// (see vitest.config.ts), so we can check exactly what Express sends and how it handles failures.
import { type IncomingHttpHeaders, type Server, createServer } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { type Tenants, setupTenants, waitFor } from "./helpers.js";

type Mode = "ok" | "slow" | "bad-request" | "server-error";

interface Received {
  headers: IncomingHttpHeaders;
  body: { organization_id: string; as_of: string; weeks: number; tasks: Record<string, unknown>[] };
}

let server: Server;
let mode: Mode = "ok";
let received: Received[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      received.push({ headers: req.headers, body: JSON.parse(raw) });
      const reply = (status: number, body: unknown) => {
        if (res.writableEnded) return;
        res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
      };
      if (mode === "slow") return void setTimeout(() => reply(200, { data: {} }), 2000);
      if (mode === "bad-request") return reply(400, { error: { code: "VALIDATION_ERROR", message: "internal detail" } });
      if (mode === "server-error") return reply(500, { error: { code: "INTERNAL_ERROR" } });
      reply(200, { data: { projectHealth: [{ status: "ON_TRACK" }] }, meta: { taskCount: received.at(-1)!.body.tasks.length } });
    });
  });
  await new Promise<void>((resolve) => server.listen(18765, "127.0.0.1", resolve));
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

let t: Tenants;
let projectId: string;
let otherProjectId: string;

beforeEach(async () => {
  mode = "ok";
  t = await setupTenants();
  projectId = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Website" })).body.data.id;
  otherProjectId = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Tooling" })).body.data.id;
  const task = (await t.agents.pm.post(`${t.base}/projects/${projectId}/tasks`).send({ title: "Design", dueDate: "2026-12-20" })).body.data;
  // Follow the allowed status flow: TODO → IN_PROGRESS → DONE
  const started = (await t.agents.pm.patch(`${t.base}/tasks/${task.id}`).send({ version: task.version, status: "IN_PROGRESS" })).body.data;
  await t.agents.pm.patch(`${t.base}/tasks/${task.id}`).send({ version: started.version, status: "DONE" });
  await t.agents.pm.post(`${t.base}/projects/${projectId}/tasks`).send({ title: "Build" });
  await t.agents.pm.post(`${t.base}/projects/${otherProjectId}/tasks`).send({ title: "Scripts" });
  const globexProject = (await t.agents.globexOwner.post(`${t.globexBase}/projects`).send({ name: "Launch" })).body.data;
  await t.agents.globexOwner.post(`${t.globexBase}/projects/${globexProject.id}/tasks`).send({ title: "Globex secret" });
  received = [];
});

describe("project analytics", () => {
  it("sends this project's tasks with the service key and request id, and returns the result", async () => {
    const res = await t.agents.pm.get(`${t.base}/analytics/projects/${projectId}?weeks=4`).set("X-Request-Id", "trace-123");

    expect(res.status).toBe(200);
    expect(res.body.data.projectHealth[0].status).toBe("ON_TRACK");

    const call = received[0]!;
    expect(call.headers["x-api-key"]).toBe("test-analytics-key-that-is-long-enough-123");
    expect(call.headers["x-request-id"]).toBe("trace-123");
    expect(call.body).toMatchObject({ organization_id: t.acme.id, weeks: 4 });
    expect(call.body.as_of).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(call.body.tasks).toHaveLength(2);
    expect(call.body.tasks.every((task) => task.project_id === projectId && task.organization_id === t.acme.id)).toBe(true);

    const done = call.body.tasks.find((task) => task.status === "DONE")!;
    expect(done.completed_at).toEqual(expect.any(String));
    expect(done.due_date).toBe("2026-12-20");
    expect(Object.keys(done).sort()).toEqual(
      ["assignee_id", "completed_at", "created_at", "due_date", "id", "organization_id", "project_id", "status"],
    );
  });

  it("organization analytics includes every project of this org and nothing from other orgs", async () => {
    const res = await t.agents.owner.get(`${t.base}/analytics`);
    expect(res.status).toBe(200);
    expect(received[0]!.body.tasks).toHaveLength(3); // 2 + 1 tasks in Acme's two projects
    expect(received[0]!.body.tasks.every((task) => task.organization_id === t.acme.id)).toBe(true);
  });

  it("another organization's project is 404 and the service is never called", async () => {
    const res = await t.agents.globexOwner.get(`${t.globexBase}/analytics/projects/${projectId}`);
    expect(res.status).toBe(404);
    expect(received).toHaveLength(0);
  });

  it("owners, PMs and auditors may read analytics; members may not", async () => {
    expect((await t.agents.auditor.get(`${t.base}/analytics`)).status).toBe(200);
    expect((await t.agents.member.get(`${t.base}/analytics`)).status).toBe(403);
  });

  it("validates the weeks parameter", async () => {
    const res = await t.agents.pm.get(`${t.base}/analytics?weeks=99`);
    expect(res.status).toBe(400);
    expect(received).toHaveLength(0);
  });
});

describe("analytics cache (Assessment 07)", () => {
  it("the second request is served from Redis; a task change invalidates the cache", async () => {
    const first = await t.agents.pm.get(`${t.base}/analytics/projects/${projectId}`);
    const second = await t.agents.pm.get(`${t.base}/analytics/projects/${projectId}`);
    expect(first.body.meta.cached).toBe(false);
    expect(second.body.meta).toMatchObject({ cached: true, cachedAt: expect.any(String) });
    expect(received).toHaveLength(1); // the service was called once

    await t.agents.pm.post(`${t.base}/projects/${projectId}/tasks`).send({ title: "New work" });
    await waitFor(async () => {
      const res = await t.agents.pm.get(`${t.base}/analytics/projects/${projectId}`);
      return res.body.meta.cached === false;
    });
    expect(received.length).toBeGreaterThanOrEqual(2);
  });
});

describe("analytics service failures", () => {
  it("a slow service times out with 503 instead of hanging", async () => {
    mode = "slow";
    const started = Date.now();
    const res = await t.agents.pm.get(`${t.base}/analytics/projects/${projectId}`);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("SERVICE_UNAVAILABLE");
    expect(Date.now() - started).toBeLessThan(1500); // ANALYTICS_TIMEOUT_MS = 500 in tests
  });

  it("a service error (5xx) becomes 503", async () => {
    mode = "server-error";
    expect((await t.agents.pm.get(`${t.base}/analytics`)).status).toBe(503);
  });

  it("a rejected request (4xx) becomes 502 without leaking the service's message", async () => {
    mode = "bad-request";
    const res = await t.agents.pm.get(`${t.base}/analytics`);
    expect(res.status).toBe(502);
    expect(res.body.error).toMatchObject({ code: "BAD_GATEWAY", message: "Analytics request failed" });
    expect(JSON.stringify(res.body)).not.toContain("internal detail");
  });

  it("an unreachable service becomes 503", async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    try {
      const res = await t.agents.pm.get(`${t.base}/analytics`);
      expect(res.status).toBe(503);
    } finally {
      await new Promise<void>((resolve) => server.listen(18765, "127.0.0.1", resolve));
    }
  });
});
