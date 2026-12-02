// Role-based and tenant-based access rules, enforced by the API (not the UI).
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { app, createOrg, createUser, loginAs, resetDb } from "./helpers.js";

let acmeId: string;
let globexId: string;

beforeEach(async () => {
  await resetDb();
  const acme = await createOrg("Acme");
  const globex = await createOrg("Globex");
  acmeId = acme.id;
  globexId = globex.id;

  await createUser("admin@worksphere.test", { isPlatformAdmin: true });
  await createUser("owner@acme.test", { orgId: acmeId, role: "OWNER" });
  await createUser("pm@acme.test", { orgId: acmeId, role: "PROJECT_MANAGER" });
  await createUser("member@acme.test", { orgId: acmeId, role: "MEMBER" });
  await createUser("auditor@acme.test", { orgId: acmeId, role: "AUDITOR" });
  await createUser("owner@globex.test", { orgId: globexId, role: "OWNER" });
});

afterAll(() => prisma.$disconnect());

describe("GET /api/v1/admin/organizations (platform admin only)", () => {
  it("allows a platform admin and paginates", async () => {
    const agent = await loginAs("admin@worksphere.test");
    const res = await agent.get("/api/v1/admin/organizations?page=1&pageSize=1");

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta).toEqual({ page: 1, pageSize: 1, total: 2 });
  });

  it("forbids an organization owner", async () => {
    const agent = await loginAs("owner@acme.test");
    const res = await agent.get("/api/v1/admin/organizations");

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("rejects an invalid pageSize", async () => {
    const agent = await loginAs("admin@worksphere.test");
    const res = await agent.get("/api/v1/admin/organizations?pageSize=1000");
    expect(res.status).toBe(400);
  });
});

describe("GET /api/v1/orgs/:orgId/members (tenant + role checks)", () => {
  it.each(["owner@acme.test", "pm@acme.test"])("allows %s to list members of their own org", async (email) => {
    const agent = await loginAs(email);
    const res = await agent.get(`/api/v1/orgs/${acmeId}/members`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(4);
    // Only Acme members are returned — never Globex.
    expect(res.body.data.map((m: { email: string }) => m.email)).not.toContain("owner@globex.test");
  });

  it.each(["member@acme.test", "auditor@acme.test"])("forbids %s (wrong role)", async (email) => {
    const agent = await loginAs(email);
    const res = await agent.get(`/api/v1/orgs/${acmeId}/members`);
    expect(res.status).toBe(403);
  });

  it("returns 404 when an Acme owner tries to read Globex (cross-tenant)", async () => {
    const agent = await loginAs("owner@acme.test");
    const res = await agent.get(`/api/v1/orgs/${globexId}/members`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("returns 404 for a malformed organization id", async () => {
    const agent = await loginAs("owner@acme.test");
    const res = await agent.get("/api/v1/orgs/not-a-uuid/members");
    expect(res.status).toBe(404);
  });

  it("returns 401 when not logged in", async () => {
    const res = await request(app).get(`/api/v1/orgs/${acmeId}/members`);
    expect(res.status).toBe(401);
  });
});
