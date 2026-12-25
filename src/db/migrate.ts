import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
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

/** Run as a program at container start, before the server. Invalid settings stop the container here. */
async function migrateAtStart(): Promise<void> {
  const { DATABASE_URL, DATA_DIR } = parseEnv(process.env);
  // Docker starts the container again and again if a migration fails. The server has not run in
  // between, so the first backup is still up to date, and more of them would only fill the disk.
  const backedUp = join(DATA_DIR, ".backed-up-before-update");
  await runMigrations(DATABASE_URL, {
    beforeUpdate: async () => {
      if (existsSync(backedUp)) return;
      await runBackup(databaseVariables(DATABASE_URL));
      await writeFile(backedUp, "");
    },
  });
  await rm(backedUp, { force: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await migrateAtStart();
