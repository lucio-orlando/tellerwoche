import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/*.ts",
  out: "./drizzle",
  // Only for a database to develop with, see "Development" in the README. A server has src/db/migrate.ts, which makes a backup first.
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
