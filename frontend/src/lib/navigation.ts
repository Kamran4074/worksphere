// Which navigation items each role sees.
// This only shapes the UI — the API enforces the real permissions.
import type { Role } from "./types";

export interface NavItem {
  label: string;
  href: string;
}

/** Roles allowed to open each org page. Also used by the server-side page guards. */
export const ORG_PAGE_ROLES = {
  dashboard: ["OWNER", "PROJECT_MANAGER", "MEMBER", "AUDITOR"],
  projects: ["OWNER", "PROJECT_MANAGER", "MEMBER", "AUDITOR"],
  members: ["OWNER", "PROJECT_MANAGER"],
  audit: ["OWNER", "AUDITOR"],
} as const satisfies Record<string, readonly Role[]>;

type OrgPage = keyof typeof ORG_PAGE_ROLES;

const ORG_PAGES: { page: OrgPage; label: string; path: string }[] = [
  { page: "dashboard", label: "Dashboard", path: "dashboard" },
  { page: "projects", label: "Projects", path: "projects" },
  { page: "members", label: "Members", path: "members" },
  { page: "audit", label: "Audit log", path: "audit" },
];

export function canAccessOrgPage(role: Role, page: OrgPage): boolean {
  return (ORG_PAGE_ROLES[page] as readonly Role[]).includes(role);
}

export function getOrgNav(orgId: string, role: Role): NavItem[] {
  return ORG_PAGES.filter((p) => canAccessOrgPage(role, p.page)).map((p) => ({
    label: p.label,
    href: `/orgs/${orgId}/${p.path}`,
  }));
}

export function getAdminNav(): NavItem[] {
  return [{ label: "Organizations", href: "/admin" }];
}
