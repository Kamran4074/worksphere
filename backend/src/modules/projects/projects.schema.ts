import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.js";
import { dateOnly, optionalDate, optionalText, searchQuery } from "../../lib/schemas.js";

export const projectStatus = z.enum(["ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED"]);

export const createProjectSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
    description: optionalText(2000),
    startDate: dateOnly.optional(),
    dueDate: dateOnly.optional(),
  })
  .refine((p) => !p.startDate || !p.dueDate || p.dueDate >= p.startDate, {
    message: "Due date cannot be before the start date",
    path: ["dueDate"],
  });

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: optionalText(2000),
    status: projectStatus.optional(),
    startDate: optionalDate,
    dueDate: optionalDate,
  })
  .refine((p) => Object.keys(p).length > 0, { message: "Provide at least one field to update" });

export const listProjectsQuery = paginationQuery.extend({
  status: projectStatus.optional(),
  q: searchQuery,
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuery>;
