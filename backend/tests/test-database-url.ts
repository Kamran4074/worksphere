// The test database is separate from the dev database, so running tests never wipes your demo data.
// Override with TEST_DATABASE_URL (e.g. in CI).
export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? "postgresql://worksphere:worksphere@localhost:5432/worksphere_test";
