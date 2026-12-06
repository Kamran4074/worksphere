// Assessment 04: token lifecycle, brute-force protection, CSRF, audit trail and the permission matrix.
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { PERMISSIONS, can } from "../src/lib/permissions.js";
import { prisma } from "../src/lib/prisma.js";
import { hashToken } from "../src/modules/auth/tokens.js";
import { PASSWORD, type Tenants, app, createUser, getCookie, resetDb, setupTenants } from "./helpers.js";

afterAll(() => prisma.$disconnect());

const login = (email: string, a = app) => request(a).post("/api/v1/auth/login").send({ email, password: PASSWORD });
const refresh = (token: string) => request(app).post("/api/v1/auth/refresh").set("Cookie", `refresh_token=${token}`);

describe("refresh-token reuse detection", () => {
  beforeEach(async () => {
    await resetDb();
    await createUser("maya@acme.test");
  });

  it("replaying a rotated token (after the grace period) revokes the whole session family", async () => {
    const original = getCookie(await login("maya@acme.test"), "refresh_token")!;
    const rotated = getCookie(await refresh(original), "refresh_token")!;

    // Pretend the rotation happened a minute ago — the replay is now clearly not a tab race.
    await prisma.refreshToken.update({
      where: { tokenHash: hashToken(original) },
      data: { revokedAt: new Date(Date.now() - 60_000) },
    });

    const replay = await refresh(original);
    expect(replay.status).toBe(401);

    // The legitimate (rotated) token is now dead too: the attacker's copy and the user's session both end.
    expect((await refresh(rotated)).status).toBe(401);
    const event = await prisma.auditEvent.findFirst({ where: { action: "auth.refresh_reuse_detected" } });
    expect(event).not.toBeNull();
  });

  it("a replay within the grace period (two tabs refreshing at once) does NOT kill the session", async () => {
    const original = getCookie(await login("maya@acme.test"), "refresh_token")!;
    const rotated = getCookie(await refresh(original), "refresh_token")!;

    expect((await refresh(original)).status).toBe(401);
    expect((await refresh(rotated)).status).toBe(200);
  });

  it("logout-all revokes every session of the user", async () => {
    const laptop = request.agent(app);
    await laptop.post("/api/v1/auth/login").send({ email: "maya@acme.test", password: PASSWORD });
    const phoneRefresh = getCookie(await login("maya@acme.test"), "refresh_token")!;

    const res = await laptop.post("/api/v1/auth/logout-all");
    expect(res.status).toBe(200);
    expect(res.body.data.revokedSessions).toBe(2);
    expect((await refresh(phoneRefresh)).status).toBe(401);
  });
});

describe("access token validation", () => {
  let userId: string;
  beforeEach(async () => {
    await resetDb();
    userId = (await createUser("maya@acme.test")).id;
  });

  const me = (token: string) => request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${token}`);
  const secret = "test-only-secret-that-is-at-least-32-characters-long";

  it("rejects an expired token", async () => {
    const expired = jwt.sign({}, secret, { subject: userId, expiresIn: -10 });
    expect((await me(expired)).status).toBe(401);
  });

  it("rejects a token signed with a different secret", async () => {
    const forged = jwt.sign({}, "some-other-secret-some-other-secret-123", { subject: userId });
    expect((await me(forged)).status).toBe(401);
  });

  it('rejects an unsigned token (alg: "none")', async () => {
    const unsigned = jwt.sign({}, "", { subject: userId, algorithm: "none" });
    expect((await me(unsigned)).status).toBe(401);
  });

  it("accepts a valid token", async () => {
    const valid = jwt.sign({}, secret, { subject: userId, expiresIn: 60 });
    expect((await me(valid)).status).toBe(200);
  });
});

describe("login rate limiting", () => {
  beforeEach(async () => {
    await resetDb();
    await createUser("maya@acme.test");
  });

  it("blocks after too many attempts for the same email and returns 429 in the standard format", async () => {
    const limited = createApp({ loginRateLimitMax: 3 });
    for (let i = 0; i < 3; i++) {
      await request(limited).post("/api/v1/auth/login").send({ email: "maya@acme.test", password: "wrong-password" });
    }

    const blocked = await request(limited).post("/api/v1/auth/login").send({ email: "maya@acme.test", password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    expect(blocked.headers["retry-after"]).toBeDefined();

    // A different account from the same IP is not blocked by this account's failures.
    const other = await request(limited).post("/api/v1/auth/login").send({ email: "other@acme.test", password: "x" });
    expect(other.status).toBe(401);
  });
});

describe("CSRF origin check", () => {
  beforeEach(async () => {
    await resetDb();
    await createUser("maya@acme.test");
  });

  it("blocks a state-changing request from a foreign origin", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("Origin", "https://evil.example.com")
      .send({ email: "maya@acme.test", password: PASSWORD });
    expect(res.status).toBe(403);
  });

  it("allows the app's own origin and requests without an Origin header", async () => {
    const own = await request(app).post("/api/v1/auth/login").set("Origin", "http://localhost:3000").send({ email: "maya@acme.test", password: PASSWORD });
    expect(own.status).toBe(200);
    expect((await login("maya@acme.test")).status).toBe(200);
  });

  it("does not block safe (GET) requests", async () => {
    const res = await request(app).get("/health").set("Origin", "https://evil.example.com");
    expect(res.status).toBe(200);
  });
});

describe("security audit trail", () => {
  let t: Tenants;
  beforeEach(async () => {
    t = await setupTenants();
  });

  it("records failed logins without the password", async () => {
    await request(app).post("/api/v1/auth/login").send({ email: "member@acme.test", password: "guess-123" });
    const event = await prisma.auditEvent.findFirst({ where: { action: "auth.login_failed" }, orderBy: { createdAt: "desc" } });
    expect(event!.metadata).toMatchObject({ email: "member@acme.test", reason: "wrong_password" });
    expect(JSON.stringify(event)).not.toContain("guess-123");
  });

  it("records cross-tenant attempts and permission denials", async () => {
    await t.agents.globexOwner.get(`${t.base}/projects`);
    await t.agents.member.post(`${t.base}/projects`).send({ name: "Not allowed" });

    const crossTenant = await prisma.auditEvent.findFirst({ where: { action: "access.denied_not_member", actorId: t.users.globexOwner.id } });
    expect(crossTenant!.metadata).toMatchObject({ attemptedOrganizationId: t.acme.id });

    const denied = await prisma.auditEvent.findFirst({ where: { action: "access.denied_permission", actorId: t.users.member.id } });
    expect(denied).toMatchObject({ organizationId: t.acme.id });
    expect(denied!.metadata).toMatchObject({ permission: "project:create", role: "MEMBER" });
  });

  it("owners and auditors can read the org audit log; members cannot; other orgs' events are not included", async () => {
    const members = (await t.agents.owner.get(`${t.base}/members`)).body.data as { membershipId: string; email: string }[];
    const m = members.find((x) => x.email === "member@acme.test")!;
    await t.agents.owner.patch(`${t.base}/members/${m.membershipId}`).send({ role: "PROJECT_MANAGER" });
    await t.agents.globexOwner.post(`${t.globexBase}/teams`).send({ name: "Globex team" });

    const asAuditor = await t.agents.auditor.get(`${t.base}/audit-events?action=membership.role_changed`);
    expect(asAuditor.status).toBe(200);
    expect(asAuditor.body.data[0]).toMatchObject({ action: "membership.role_changed", metadata: { from: "MEMBER", to: "PROJECT_MANAGER" } });

    const all = await t.agents.owner.get(`${t.base}/audit-events?pageSize=100`);
    expect(all.body.data.every((e: { action: string }) => !e.action.includes("team"))).toBe(true);

    expect((await t.agents.member2.get(`${t.base}/audit-events`)).status).toBe(403);
  });
});

describe("auditor is strictly read-only", () => {
  it("every write endpoint returns 403 for an auditor, while reads succeed", async () => {
    const t = await setupTenants();
    const project = (await t.agents.pm.post(`${t.base}/projects`).send({ name: "Audit me" })).body.data;
    const task = (await t.agents.pm.post(`${t.base}/projects/${project.id}/tasks`).send({ title: "Task" })).body.data;
    const a = t.agents.auditor;

    const writes = [
      a.patch(t.base).send({ name: "x y" }),
      a.post(`${t.base}/invitations`).send({ email: "x@example.test", role: "MEMBER" }),
      a.post(`${t.base}/teams`).send({ name: "Team" }),
      a.post(`${t.base}/projects`).send({ name: "Project" }),
      a.patch(`${t.base}/projects/${project.id}`).send({ name: "Renamed" }),
      a.delete(`${t.base}/projects/${project.id}`),
      a.post(`${t.base}/projects/${project.id}/milestones`).send({ title: "Milestone" }),
      a.post(`${t.base}/projects/${project.id}/tasks`).send({ title: "Task 2" }),
      a.patch(`${t.base}/tasks/${task.id}`).send({ version: 1, title: "Changed" }),
      a.delete(`${t.base}/tasks/${task.id}`),
      a.post(`${t.base}/tasks/${task.id}/comments`).send({ body: "Hello" }),
    ];
    for (const res of await Promise.all(writes)) expect(res.status).toBe(403);

    const reads = [
      a.get(t.base),
      a.get(`${t.base}/projects`),
      a.get(`${t.base}/tasks/${task.id}`),
      a.get(`${t.base}/activity`),
      a.get(`${t.base}/audit-events`),
    ];
    for (const res of await Promise.all(reads)) expect(res.status).toBe(200);
  });
});

describe("permission map", () => {
  it("encodes the agreed role rules", () => {
    expect(can("AUDITOR", "task:update")).toBe(false);
    expect(can("AUDITOR", "audit:read")).toBe(true);
    expect(can("MEMBER", "task:create")).toBe(true);
    expect(can("MEMBER", "project:create")).toBe(false);
    expect(can("PROJECT_MANAGER", "project:delete")).toBe(false);
    expect(can("OWNER", "member:manage")).toBe(true);
  });

  it("the owner holds every permission; the auditor holds only read permissions", () => {
    for (const permission of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) {
      expect(can("OWNER", permission)).toBe(true);
      if (can("AUDITOR", permission)) expect(permission.endsWith(":read")).toBe(true);
    }
  });
});
