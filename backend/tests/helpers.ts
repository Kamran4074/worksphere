// Shared test helpers: reset the database and create users/orgs quickly.
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../src/app.js";
import type { MembershipRole } from "../src/generated/prisma/enums.js";
import { prisma } from "../src/lib/prisma.js";

export const app = createApp();
export const PASSWORD = "Password123!";

export async function resetDb() {
  // CASCADE also empties every table that references these (projects, tasks, comments, activity...).
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "users", "organizations", "failed_jobs", "webhook_events" RESTART IDENTITY CASCADE');
}

export async function createOrg(name: string) {
  return prisma.organization.create({ data: { name, slug: `${name.toLowerCase()}-${Date.now()}-${Math.random()}` } });
}

export async function createUser(email: string, opts: { isPlatformAdmin?: boolean; orgId?: string; role?: MembershipRole } = {}) {
  const user = await prisma.user.create({
    data: {
      email,
      name: email.split("@")[0]!,
      passwordHash: await bcrypt.hash(PASSWORD, 4),
      isPlatformAdmin: opts.isPlatformAdmin ?? false,
    },
  });
  if (opts.orgId && opts.role) {
    await prisma.membership.create({ data: { userId: user.id, organizationId: opts.orgId, role: opts.role } });
  }
  return user;
}

/** Logs in and returns an agent that keeps cookies, like a browser. */
export async function loginAs(email: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status}`);
  return agent;
}

/**
 * Standard scenario used by most API tests:
 * Acme (owner, pm, member, member2, auditor) and Globex (owner) — two tenants.
 */
export async function setupTenants() {
  await resetDb();
  const acme = await createOrg("Acme");
  const globex = await createOrg("Globex");
  const users = {
    owner: await createUser("owner@acme.test", { orgId: acme.id, role: "OWNER" }),
    pm: await createUser("pm@acme.test", { orgId: acme.id, role: "PROJECT_MANAGER" }),
    member: await createUser("member@acme.test", { orgId: acme.id, role: "MEMBER" }),
    member2: await createUser("member2@acme.test", { orgId: acme.id, role: "MEMBER" }),
    auditor: await createUser("auditor@acme.test", { orgId: acme.id, role: "AUDITOR" }),
    globexOwner: await createUser("owner@globex.test", { orgId: globex.id, role: "OWNER" }),
  };
  const agents = {
    owner: await loginAs("owner@acme.test"),
    pm: await loginAs("pm@acme.test"),
    member: await loginAs("member@acme.test"),
    member2: await loginAs("member2@acme.test"),
    auditor: await loginAs("auditor@acme.test"),
    globexOwner: await loginAs("owner@globex.test"),
  };
  return { acme, globex, users, agents, base: `/api/v1/orgs/${acme.id}`, globexBase: `/api/v1/orgs/${globex.id}` };
}

export type Tenants = Awaited<ReturnType<typeof setupTenants>>;

/** Extracts a cookie value from a Set-Cookie header list. */
export function getCookie(res: request.Response, name: string): string | undefined {
  const raw = res.headers["set-cookie"] as unknown as string[] | undefined;
  const match = raw?.find((c) => c.startsWith(`${name}=`));
  return match?.split(";")[0]?.slice(name.length + 1);
}

/** Logs in and returns the raw access token (for Socket.IO clients and Bearer requests). */
export async function accessTokenFor(email: string): Promise<string> {
  const res = await request(app).post("/api/v1/auth/login").send({ email, password: PASSWORD });
  const token = getCookie(res, "access_token");
  if (!token) throw new Error(`login failed for ${email}`);
  return token;
}

/** Polls until `check` returns a truthy value (background jobs, fire-and-forget work). */
export async function waitFor<T>(check: () => Promise<T | undefined | null | false>, timeoutMs = 5000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error("waitFor: condition not met in time");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
