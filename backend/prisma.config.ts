// Prisma CLI configuration (Prisma 7).
// The CLI does not read .env by itself, so we load it here.
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // process.env (not env()) so `prisma generate` works without a database URL, e.g. in CI.
    url: process.env["DATABASE_URL"],
  },
});
