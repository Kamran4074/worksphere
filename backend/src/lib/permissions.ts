// Central role → permission map (RBAC). Routes ask for a PERMISSION, never for a role,
// so "who may do what" is decided in exactly one place and can be reviewed as a table.
//
// Record-level rules that depend on the data (a member editing only their own task,
// a comment's author) are checked in the services, on top of these permissions.
import type { MembershipRole } from "../generated/prisma/enums.js";

const OWNER: MembershipRole[] = ["OWNER"];
const MANAGERS: MembershipRole[] = ["OWNER", "PROJECT_MANAGER"];
const CONTRIBUTORS: MembershipRole[] = ["OWNER", "PROJECT_MANAGER", "MEMBER"];
const EVERYONE: MembershipRole[] = ["OWNER", "PROJECT_MANAGER", "MEMBER", "AUDITOR"];

export const PERMISSIONS = {
  "organization:read": EVERYONE,
  "organization:update": OWNER,
  "member:read": MANAGERS,
  "member:manage": OWNER,
  "invitation:manage": OWNER,
  "team:read": EVERYONE,
  "team:manage": OWNER,
  "project:read": EVERYONE,
  "project:create": MANAGERS,
  "project:update": MANAGERS,
  "project:delete": OWNER,
  "milestone:manage": MANAGERS,
  "task:read": EVERYONE,
  "task:create": CONTRIBUTORS,
  "task:update": CONTRIBUTORS, // + service: members only their own tasks
  "task:delete": MANAGERS,
  "comment:read": EVERYONE,
  "comment:write": CONTRIBUTORS, // + service: edit = author, delete = author or owner
  "activity:read": EVERYONE,
  "attachment:read": EVERYONE,
  "attachment:write": CONTRIBUTORS, // + service: delete = uploader or manager
  "workflow:read": EVERYONE,
  "workflow:manage": MANAGERS,
  "analytics:read": ["OWNER", "PROJECT_MANAGER", "AUDITOR"], // workload shows everyone's open work
  "audit:read": ["OWNER", "AUDITOR"],
} as const satisfies Record<string, MembershipRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: MembershipRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly MembershipRole[]).includes(role);
}

/** Managers can change any task; used by the task service for record-level checks. */
export const isManager = (role: MembershipRole) => MANAGERS.includes(role);
