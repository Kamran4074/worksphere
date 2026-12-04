import { z } from "zod";
import { optionalText, uuidField } from "../../lib/schemas.js";

export const createTeamSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  description: optionalText(500),
});

export const updateTeamSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: optionalText(500),
  })
  .refine((t) => Object.keys(t).length > 0, { message: "Provide at least one field to update" });

export const addTeamMemberSchema = z.object({ userId: uuidField });

export type CreateTeamInput = z.infer<typeof createTeamSchema>;
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;
