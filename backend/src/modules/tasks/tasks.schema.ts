import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.js";
import { dateOnly, optionalDate, optionalText, searchQuery, uuidField } from "../../lib/schemas.js";

export const taskStatus = z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"]);
export const taskPriority = z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]);

export type TaskStatusValue = z.infer<typeof taskStatus>;

/**
 * Allowed status changes. Anything else is rejected with 400.
 * To allow e.g. TODO → DONE directly, add "DONE" to the TODO list.
 */
export const STATUS_TRANSITIONS: Record<TaskStatusValue, TaskStatusValue[]> = {
  TODO: ["IN_PROGRESS"],
  IN_PROGRESS: ["TODO", "IN_REVIEW", "DONE"],
  IN_REVIEW: ["IN_PROGRESS", "DONE"],
  DONE: ["IN_PROGRESS"],
};

export const createTaskSchema = z.object({
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(200),
  description: optionalText(5000),
  priority: taskPriority.optional(),
  dueDate: dateOnly.optional(),
  assigneeId: uuidField.nullable().optional(),
  milestoneId: uuidField.nullable().optional(),
  /** Set to create a subtask. Only one level of nesting is allowed. */
  parentTaskId: uuidField.optional(),
});

export const updateTaskSchema = z
  .object({
    /** The version the client last read. Required — this is how silent overwrites are prevented. */
    version: z.number({ error: "version is required" }).int().positive(),
    title: z.string().trim().min(2).max(200).optional(),
    description: optionalText(5000),
    status: taskStatus.optional(),
    priority: taskPriority.optional(),
    dueDate: optionalDate,
    assigneeId: uuidField.nullable().optional(),
    milestoneId: uuidField.nullable().optional(),
  })
  .refine((t) => Object.keys(t).some((k) => k !== "version"), { message: "Provide at least one field to update" });

export const listTasksQuery = paginationQuery.extend({
  status: taskStatus.optional(),
  priority: taskPriority.optional(),
  assigneeId: uuidField.optional(),
  milestoneId: uuidField.optional(),
  /** Without this, only top-level tasks are listed; with it, the subtasks of that task. */
  parentTaskId: uuidField.optional(),
  q: searchQuery,
  sort: z.enum(["createdAt", "dueDate", "priority"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type ListTasksQuery = z.infer<typeof listTasksQuery>;
