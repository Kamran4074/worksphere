// Shapes returned by the Express API (keep in sync with backend responses).

export type Role = "OWNER" | "PROJECT_MANAGER" | "MEMBER" | "AUDITOR";

export interface Membership {
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  role: Role;
}

export interface Me {
  id: string;
  name: string;
  email: string;
  isPlatformAdmin: boolean;
  memberships: Membership[];
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: "Organization owner",
  PROJECT_MANAGER: "Project manager",
  MEMBER: "Team member",
  AUDITOR: "Auditor",
};
