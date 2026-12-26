import { randomBytes } from "node:crypto";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { runMigrations } from "@/db/migrate";

// The server started by compose.test.yaml. Several working copies can each use one of their own.
const SERVER_URL = `postgres://test:test@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/test`;

type Hooks = { beforeUpdate?: () => Promise<void> };

/**
 * Creates a migrated, empty schema for one test file.
 * Point DATABASE_URL at `url` before the app code first uses the database.
 */
export async function createTestDatabase(
  migrationsFolder = "drizzle",
  { steps = Infinity, beforeUpdate }: { steps?: number } & Hooks = {},
) {
  const schema = `test_${randomBytes(8).toString("hex")}`;
  // Extensions are in "public". The name tells the connections of different test files apart.
  const url = `${SERVER_URL}?search_path=${schema},public&application_name=${schema}`;
  await createExtensions();
  await migrateSchema({ schema, url }, migrationsFolder, { steps, beforeUpdate });
  return {
    schema,
    url,
    /** Runs the migrations that `steps` left out. */
    migrateFully: (hooks: Hooks = {}) => migrateSchema({ schema, url }, migrationsFolder, hooks),
    async drop() {
      const client = postgres(SERVER_URL, { max: 1, onnotice: () => {} });
      await client`drop schema if exists ${client(schema)} cascade`;
      await client.end();
    },
  };
}

/**
 * Extensions belong to the whole database. Created by a migration, they would land in the schema of one
 * test file and disappear with it, while the others still use them.
 */
async function createExtensions() {
  const client = postgres(SERVER_URL, { max: 1, onnotice: () => {} });
  // One file at a time, as creating the same extension twice at once fails.
  await client.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('extensions'))`;
    await tx`create extension if not exists pg_trgm with schema public`;
  });
  await client.end();
}

async function migrateSchema(
  { schema, url }: { schema: string; url: string },
  migrationsFolder: string,
  { steps = Infinity, beforeUpdate }: { steps?: number } & Hooks,
) {
  // drizzle-kit writes "public". into references and types, which would escape the schema.
  const folder = await mkdtemp(join(tmpdir(), "migrations-"));
  try {
    await cp(migrationsFolder, folder, { recursive: true });
    for (const name of await readdir(folder)) {
      if (!name.endsWith(".sql")) continue;
      const sql = await readFile(join(folder, name), "utf8");
      await writeFile(join(folder, name), sql.replaceAll('"public".', ""));
    }
    const journalFile = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(await readFile(journalFile, "utf8"));
    await writeFile(journalFile, JSON.stringify({ ...journal, entries: journal.entries.slice(0, steps) }));
    await runMigrations(url, { migrationsFolder: folder, migrationsSchema: schema, beforeUpdate });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
