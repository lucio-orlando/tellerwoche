import postgres from "postgres";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { isUpToDate } from "@/db/migrate";
import { createTestDatabase } from "./database";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let client: postgres.Sql;

beforeAll(async () => {
  database = await createTestDatabase("drizzle", { steps: 2 });
  client = postgres(database.url, { max: 1 });
});

afterAll(async () => {
  await client.end();
  await database.drop();
});

const applied = async () => (await client`select id from __drizzle_migrations`).length;

test("nothing is backed up before the very first migration", async () => {
  const beforeUpdate = vi.fn(async () => {});
  const fresh = await createTestDatabase("drizzle", { beforeUpdate });
  await fresh.drop();
  expect(beforeUpdate).not.toHaveBeenCalled();
});

test("the app may only start with all migrations, and checking runs none", async () => {
  const check = (migrationsSchema: string) => isUpToDate(database.url, { migrationsSchema });
  expect(await check(database.schema)).toBe(false);
  expect(await check("missing")).toBe(false);
  expect(await applied()).toBe(2);

  const complete = await createTestDatabase();
  expect(await isUpToDate(complete.url, { migrationsSchema: complete.schema })).toBe(true);
  await complete.drop();
});

test("no migration runs if the backup before it fails", async () => {
  const beforeUpdate = async () => {
    throw new Error("The disk is full");
  };
  await expect(database.migrateFully({ beforeUpdate })).rejects.toThrow("The disk is full");
  expect(await applied()).toBe(2);
});

test("the backup is made once, before the pending migrations", async () => {
  const seen: number[] = [];
  const beforeUpdate = async () => {
    seen.push(await applied());
  };
  await database.migrateFully({ beforeUpdate });
  await database.migrateFully({ beforeUpdate });
  expect(seen).toEqual([2]);
  expect(await applied()).toBeGreaterThan(2);
});
