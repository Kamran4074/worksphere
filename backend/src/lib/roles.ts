import type { MembershipRole } from "../generated/prisma/enums.js";

/** Can manage projects, milestones, any task. */
export const MANAGERS: MembershipRole[] = ["OWNER", "PROJECT_MANAGER"];

/** Can create and work on tasks and comments (everyone except the read-only auditor). */
export const CONTRIBUTORS: MembershipRole[] = ["OWNER", "PROJECT_MANAGER", "MEMBER"];

/** Every role, including the read-only auditor. */
export const ALL_ROLES: MembershipRole[] = ["OWNER", "PROJECT_MANAGER", "MEMBER", "AUDITOR"];
