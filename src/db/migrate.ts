import { existsSync } from "node:fs";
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
    if (last !== null && last < newestMigration(migrationsFolder)) await beforeUpdate();
    await migrate(drizzle(client), { migrationsFolder, migrationsSchema });
  } finally {
    await client.end();
  }
}

/** Whether no migration is pending. Changes nothing. */
export async function isUpToDate(
  databaseUrl: string,
  { migrationsFolder = "drizzle", migrationsSchema = "drizzle" } = {},
): Promise<boolean> {
  const client = postgres(databaseUrl, { max: 1, connect_timeout: 5 });
  try {
    const last = await lastMigration(client, migrationsSchema);
    return last !== null && last >= newestMigration(migrationsFolder);
  } finally {
    await client.end();
  }
}

/** Drizzle also compares only these times to find pending migrations. */
const newestMigration = (migrationsFolder: string) =>
  Math.max(...readMigrationFiles({ migrationsFolder }).map(({ folderMillis }) => folderMillis));

/** When the newest applied migration was written, or null for a new database. */
async function lastMigration(client: postgres.Sql, schema: string): Promise<number | null> {
  const table = `${schema}.__drizzle_migrations`;
  const [found] = await client`select to_regclass(${table}) is not null as exists`;
  if (!found?.exists) return null;
  const [last] = await client`select max(created_at) as written from ${client(table)}`;
  return last?.written ? Number(last.written) : null;
}

/** Before the server starts: only looks, as Docker can also start the app without the service "prepare". */
async function checkStart(databaseUrl: string): Promise<void> {
  const ready = await isUpToDate(databaseUrl).catch((error) => {
    // Normal while the whole server boots. Docker starts the app again until the database is there.
    stop(`The database cannot be used yet: ${error.message || error.code}. The app tries again.`);
  });
  if (!ready) stop("The database is not up to date. Start the app with: docker compose up -d");
}

function stop(reason: string): never {
  console.error(reason);
  process.exit(1);
}

// Run as a program, with --check only for the check. Invalid settings stop the start here.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { DATABASE_URL, DATA_DIR } = parseEnv(process.env);
  // See scripts/restore.sh. Until it is finished, the images may not belong to the database.
  if (existsSync(join(DATA_DIR, ".restore"))) {
    stop("A restore was interrupted. Finish it with: docker compose run --rm restore");
  }
  if (process.argv.includes("--check")) await checkStart(DATABASE_URL);
  else await runMigrations(DATABASE_URL, { beforeUpdate: () => runBackup(databaseVariables(DATABASE_URL)) });
}
