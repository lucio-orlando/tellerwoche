import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { databaseVariables, runBackup } from "@/backup";
import { type Env, parseDatabaseEnv, parseEnv } from "@/env";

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

/** Whether the setup is done. Only for a database that is up to date. */
export async function hasHousehold(databaseUrl: string): Promise<boolean> {
  const client = postgres(databaseUrl, { max: 1, connect_timeout: 5 });
  try {
    return (await client`select from household limit 1`).length > 0;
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
async function checkStart({ DATABASE_URL, SETUP_TOKEN }: Env): Promise<void> {
  const problem = await problemAtStart(DATABASE_URL, !!SETUP_TOKEN).catch(
    // Normal while the whole server boots. Docker starts the app again until the database is there.
    (error) => `The database cannot be used yet: ${error.message || error.code}. The app tries again.`,
  );
  if (problem) stop(problem);
}

async function problemAtStart(databaseUrl: string, hasSetupToken: boolean): Promise<string | null> {
  if (!(await isUpToDate(databaseUrl))) return "The database is not up to date. Start the app with: docker compose up -d";
  if (hasSetupToken || (await hasHousehold(databaseUrl))) return null;
  return (
    "SETUP_TOKEN is missing, and without it nobody can create the household. " +
    "Set it in .env to the result of: openssl rand -hex 32. Then run: docker compose up -d"
  );
}

function stop(reason: string): never {
  console.error(reason);
  process.exit(1);
}

// Run as a program, with --check only for the check. Invalid settings stop the start here.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { DATABASE_URL, DATA_DIR } = parseDatabaseEnv(process.env);
  // See scripts/restore.sh. Until it is finished, the images may not belong to the database.
  if (existsSync(join(DATA_DIR, ".restore"))) {
    stop("A restore was interrupted. Finish it with: docker compose run --rm restore");
  }
  // The check is for the app, which needs all of its settings.
  if (process.argv.includes("--check")) await checkStart(parseEnv(process.env));
  else await runMigrations(DATABASE_URL, { beforeUpdate: () => runBackup(databaseVariables(DATABASE_URL)) });
}
