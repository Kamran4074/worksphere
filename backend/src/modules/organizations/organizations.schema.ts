import { z } from "zod";

export const membershipRole = z.enum(["OWNER", "PROJECT_MANAGER", "MEMBER", "AUDITOR"]);

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
});

export const updateMemberRoleSchema = z.object({ role: membershipRole });

export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
