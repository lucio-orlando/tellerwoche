import { pathToFileURL } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { databaseVariables, runBackup } from "@/backup";
import { parseEnv } from "@/env";

/** `beforeUpdate` runs before pending migrations of a database that is in use. If it fails, none of them runs. */
export async function runMigrations(
  databaseUrl: string,
  { migrationsFolder = "drizzle", migrationsSchema = "drizzle", beforeUpdate = async () => {} } = {},
): Promise<void> {
  // Notices such as "schema already exists, skipping" are expected on every start.
  const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    const last = await lastMigration(client, migrationsSchema);
    // The same comparison as in Drizzle.
    const isPending = readMigrationFiles({ migrationsFolder }).some(({ folderMillis }) => last !== null && last < folderMillis);
    if (isPending) await beforeUpdate();
    await migrate(drizzle(client), { migrationsFolder, migrationsSchema });
  } finally {
    await client.end();
  }
}

/** When the newest applied migration was written, or null for a new database. */
async function lastMigration(client: postgres.Sql, schema: string): Promise<number | null> {
  const table = `${schema}.__drizzle_migrations`;
  const [found] = await client`select to_regclass(${table}) is not null as exists`;
  if (!found?.exists) return null;
  const [last] = await client`select max(created_at) as written from ${client(table)}`;
  return last?.written ? Number(last.written) : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Run as a program before the server starts. Invalid settings stop the start here.
  const { DATABASE_URL } = parseEnv(process.env);
  await runMigrations(DATABASE_URL, { beforeUpdate: () => runBackup(databaseVariables(DATABASE_URL)) });
}
