import { defineConfig } from "vitest/config";
import { testDatabaseUrl } from "./tests/test-database-url.js";

// Tests run against a REAL PostgreSQL test database (not mocks), so constraints and
// transactions behave exactly as in production.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Test files share one database, so run them one after another.
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testDatabaseUrl,
      JWT_ACCESS_SECRET: "test-only-secret-that-is-at-least-32-characters-long",
      BCRYPT_ROUNDS: "4", // fast hashing in tests only
      // Tests log in many times; the dedicated rate-limit test builds an app with a low limit.
      LOGIN_RATE_LIMIT_MAX: "100000",
      AUTH_RATE_LIMIT_MAX: "100000",
      // analytics.test.ts starts a fake analytics service on this port.
      ANALYTICS_URL: "http://127.0.0.1:18765",
      ANALYTICS_API_KEY: "test-analytics-key-that-is-long-enough-123",
      ANALYTICS_TIMEOUT_MS: "500",
      // Redis database 1 with its own prefix: tests never touch development jobs.
      REDIS_URL: "redis://localhost:6379/1",
      QUEUE_PREFIX: "test",
      RUN_WORKER: "false",
      // Assessment 08: real Mailpit and MinIO from docker-compose; tests use their own bucket.
      SMTP_HOST: "localhost",
      SMTP_PORT: "1025",
      S3_ENDPOINT: "http://localhost:9000",
      S3_BUCKET: "worksphere-test",
      S3_ACCESS_KEY_ID: "worksphere",
      S3_SECRET_ACCESS_KEY: "worksphere-dev-secret",
      ATTACHMENT_MAX_BYTES: "1048576", // 1 MB keeps the size tests small
      WEBHOOK_GIT_SECRET: "test-webhook-secret-that-is-long-enough-123",
      WEBHOOK_TOLERANCE_SECONDS: "300",
    },
  },
});
