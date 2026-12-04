// Server-only session helpers used by layouts and pages (Server Components).
import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { canAccessOrgPage, type ORG_PAGE_ROLES } from "./navigation";
import type { Me } from "./types";

const API_URL = process.env.API_URL ?? "http://localhost:4000";

/**
 * Fetches the current user from the API, forwarding the browser's cookies.
 * `cache` makes it run once per request even if several layouts/pages call it.
 * Returns null when not logged in (or the session expired).
 */
export const getMe = cache(async (): Promise<Me | null> => {
  const cookieHeader = (await cookies()).toString();
  if (!cookieHeader) return null;

  const res = await fetch(`${API_URL}/api/v1/auth/me`, {
    headers: { cookie: cookieHeader },
    cache: "no-store",
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`Failed to load session (status ${res.status})`);
  return ((await res.json()) as { data: Me }).data;
});

/** Use at the top of any protected layout/page. Redirects to /login if there is no valid session. */
export async function requireSession(): Promise<Me> {
  const me = await getMe();
  if (!me) redirect("/login");
  return me;
}

/** Ensures the user belongs to the org (else 404) and, optionally, may open this page (else /forbidden). */
export async function requireOrgAccess(orgId: string, page?: keyof typeof ORG_PAGE_ROLES) {
  const me = await requireSession();
  const membership = me.memberships.find((m) => m.organizationId === orgId);
  if (!membership) notFound();
  if (page && !canAccessOrgPage(membership.role, page)) redirect("/forbidden");
  return { me, membership };
}
