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

export type TaskStatus = "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE";

export const STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: "To do",
  IN_PROGRESS: "In progress",
  IN_REVIEW: "In review",
  DONE: "Done",
};

/** Allowed moves (mirrors the API; the API is the one that enforces them). */
export const STATUS_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  TODO: ["IN_PROGRESS"],
  IN_PROGRESS: ["TODO", "IN_REVIEW", "DONE"],
  IN_REVIEW: ["IN_PROGRESS", "DONE"],
  DONE: ["IN_PROGRESS"],
};

export interface Project {
  id: string;
  name: string;
  description: string | null;
  status: "ACTIVE" | "ON_HOLD" | "COMPLETED" | "ARCHIVED";
  taskCount?: number;
}

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  dueDate: string | null;
  version: number;
  assignee: { id: string; name: string } | null;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  taskId: string | null;
  readAt: string | null;
  createdAt: string;
}

/** Roles that may create and edit tasks (auditors are read-only). */
export const canEditTasks = (role: Role) => role !== "AUDITOR";
export const canManageProjects = (role: Role) => role === "OWNER" || role === "PROJECT_MANAGER";
export const canReadAnalytics = (role: Role) => role !== "MEMBER";

/** A file on a task (Assessment 08). Bytes live in object storage; download via a presigned URL. */
export interface Attachment {
  id: string;
  taskId: string;
  fileName: string;
  size: number;
  mimeType: string;
  status: "PENDING" | "READY";
  createdAt: string;
  uploader: { id: string; name: string };
}
