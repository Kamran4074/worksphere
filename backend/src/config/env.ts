// Loads and validates environment variables once at startup.
// If a required variable is missing or invalid, the process fails fast with a clear message.
import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
  /** Browser origins allowed to send state-changing requests (comma-separated). */
  APP_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((value) => value.split(",").map((o) => o.trim()).filter(Boolean)),
  /** Login attempts per IP + email per 15 minutes. */
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  /** Other auth requests (register, refresh, invitation accept) per IP per 15 minutes. */
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  /** FastAPI analytics service (Assessment 06). Without a key, analytics endpoints answer 503. */
  ANALYTICS_URL: z.url().default("http://localhost:8000"),
  ANALYTICS_API_KEY: z.string().min(32, "ANALYTICS_API_KEY must be at least 32 characters").optional(),
  ANALYTICS_TIMEOUT_MS: z.coerce.number().int().positive().default(3000),
  /** Redis: job queues (BullMQ) and the analytics cache (Assessment 07). */
  REDIS_URL: z.string().default("redis://localhost:6379"),
  /** Prefix for all queue keys in Redis, so environments sharing a Redis never mix jobs. */
  QUEUE_PREFIX: z.string().default("worksphere"),
  /** Run the job workers inside the API process (Render free tier has no separate workers). */
  RUN_WORKER: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  /** Public URL of the web app, used for links in emails. */
  APP_URL: z.url().default("http://localhost:3000"),
  /** Email over SMTP (Assessment 08): Mailpit locally, a sandbox provider (Mailtrap) in production. */
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default("WorkSphere <no-reply@worksphere.test>"),
  /** S3-compatible object storage for attachments: MinIO locally, any S3 provider in production. */
  S3_ENDPOINT: z.url().optional(), // empty = AWS S3
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("worksphere-attachments"),
  S3_ACCESS_KEY_ID: z.string().default("worksphere"),
  S3_SECRET_ACCESS_KEY: z.string().default("worksphere-dev-secret"),
  /** MinIO and most S3-compatible providers need path-style URLs (http://host/bucket/key). */
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  /** Create the bucket at startup if it is missing (local development and tests). */
  S3_AUTO_CREATE_BUCKET: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  ATTACHMENT_MAX_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  /** Shared secret for the signed inbound webhook from the Git provider. Without it the endpoint answers 503. */
  WEBHOOK_GIT_SECRET: z.string().min(32, "WEBHOOK_GIT_SECRET must be at least 32 characters").optional(),
  /** Reject webhook deliveries whose signed timestamp is older/newer than this (replay protection). */
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().positive().default(300),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Print only variable names and problems — never the values (they may be secrets).
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  console.error(`Invalid environment configuration:\n${problems}`);
  process.exit(1);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === "production";
