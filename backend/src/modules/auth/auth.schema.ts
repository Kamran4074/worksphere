import { z } from "zod";

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address").max(254));

// bcrypt only uses the first 72 bytes of a password, so longer ones are rejected.
const password = z.string().min(8, "Password must be at least 8 characters").max(72, "Password is too long");

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  email,
  password,
  organizationName: z.string().trim().min(2, "Organization name must be at least 2 characters").max(100),
});

export const loginSchema = z.object({
  email,
  // No length rules on login: we never tell an attacker which part was wrong.
  password: z.string().min(1, "Password is required").max(200),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
