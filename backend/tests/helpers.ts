// Shared test helpers: reset the database and create users/orgs quickly.
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../src/app.js";
import type { MembershipRole } from "../src/generated/prisma/enums.js";
import { prisma } from "../src/lib/prisma.js";

export const app = createApp();
export const PASSWORD = "Password123!";

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "refresh_tokens", "memberships", "users", "organizations" RESTART IDENTITY CASCADE',
  );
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

/** Extracts a cookie value from a Set-Cookie header list. */
export function getCookie(res: request.Response, name: string): string | undefined {
  const raw = res.headers["set-cookie"] as unknown as string[] | undefined;
  const match = raw?.find((c) => c.startsWith(`${name}=`));
  return match?.split(";")[0]?.slice(name.length + 1);
}
