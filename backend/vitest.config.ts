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
    },
  },
});
