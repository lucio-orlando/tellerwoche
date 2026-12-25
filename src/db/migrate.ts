import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { parseEnv } from "@/env";

export async function runMigrations(
  databaseUrl: string,
  { migrationsFolder = "drizzle", migrationsSchema = "drizzle" } = {},
): Promise<void> {
  // Notices such as "schema already exists, skipping" are expected on every start.
  const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder, migrationsSchema });
  } finally {
    await client.end();
  }
}

// Run as a program at container start. Invalid settings stop the container here.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runMigrations(parseEnv(process.env).DATABASE_URL);
}
