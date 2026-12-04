import { z } from "zod";
import { membershipRole } from "../organizations/organizations.schema.js";

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254));

export const createInvitationSchema = z.object({
  email,
  role: membershipRole,
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(20, "Invalid invitation token").max(200),
  /** Needed only when the invited email has no account yet. */
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100).optional(),
  password: z.string().min(8, "Password must be at least 8 characters").max(72, "Password is too long").optional(),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
