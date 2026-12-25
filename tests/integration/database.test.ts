import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestDatabase } from "./database";

// Shaped like drizzle-kit output, including its "public". qualification.
const migration = `CREATE TABLE "parent" ("id" integer PRIMARY KEY);
--> statement-breakpoint
CREATE TABLE "child" ("parent_id" integer REFERENCES "public"."parent"("id"));`;

let folder: string;
const databases: Awaited<ReturnType<typeof createTestDatabase>>[] = [];

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "fixture-"));
  await mkdir(join(folder, "meta"));
  await writeFile(join(folder, "0000_fixture.sql"), migration);
  await writeFile(
    join(folder, "meta", "_journal.json"),
    JSON.stringify({
      version: "7",
      dialect: "postgresql",
      entries: [{ idx: 0, version: "7", when: 1, tag: "0000_fixture", breakpoints: true }],
    }),
  );
});

afterAll(async () => {
  for (const database of databases) await database.drop();
  await rm(folder, { recursive: true, force: true });
});

test("each test database is migrated into its own schema", async () => {
  databases.push(await createTestDatabase(folder), await createTestDatabase(folder));
  const [first, second] = databases.map((database) => postgres(database.url, { max: 1 }));

  await first!`insert into parent (id) values (1)`;
  await first!`insert into child (parent_id) values (1)`;

  expect(await first!`select id from parent`).toHaveLength(1);
  expect(await second!`select id from parent`).toHaveLength(0);
  await Promise.all([first!.end(), second!.end()]);
});
