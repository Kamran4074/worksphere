// Runs once before all tests: applies migrations to the test database.
import { execSync } from "node:child_process";
import { testDatabaseUrl } from "./test-database-url.js";

export default function setup() {
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
  });
}
