import { z } from "zod";
import { dateOnly, optionalDate, optionalText } from "../../lib/schemas.js";

export const createMilestoneSchema = z.object({
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(120),
  description: optionalText(2000),
  dueDate: dateOnly.optional(),
});

export const updateMilestoneSchema = z
  .object({
    title: z.string().trim().min(2).max(120).optional(),
    description: optionalText(2000),
    dueDate: optionalDate,
    status: z.enum(["OPEN", "COMPLETED"]).optional(),
  })
  .refine((m) => Object.keys(m).length > 0, { message: "Provide at least one field to update" });

export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;
