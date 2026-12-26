import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { hasHousehold, isUpToDate } from "@/db/migrate";
import { createTestDatabase } from "./database";

const ID = "00000000-0000-4000-8000-000000000001";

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

test("the start can tell whether the setup is done, and then needs no code for it", async () => {
  const complete = await createTestDatabase();
  const sql = postgres(complete.url, { max: 1 });
  try {
    expect(await hasHousehold(complete.url)).toBe(false);
    await sql`insert into household (name) values ('Zuhause')`;
    expect(await hasHousehold(complete.url)).toBe(true);
  } finally {
    await sql.end();
    await complete.drop();
  }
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

test("what was ticked before there were packages counts with the amount that somebody said", async () => {
  const older = await createTestDatabase("drizzle", { steps: 14 });
  const sql = postgres(older.url, { max: 1 });
  try {
    await sql`insert into household (id, name) values (${ID}, 'Zuhause')`;
    await sql`insert into food (id, household_id, name, section, tracking, kcal, protein, fat, carbs) values (${ID}, ${ID}, 'Reis', 'vorrat', 'amount', 1, 1, 1, 1)`;
    await sql`insert into shopping_list (id, household_id, start_date, end_date) values (${ID}, ${ID}, '2026-12-26', '2026-12-28')`;
    await sql`insert into stock_change (id, household_id, food_id, at, mode, grams, reason) values (${ID}, ${ID}, ${ID}, now(), 'set', 300, 'bought')`;
    const item = { household_id: ID, list_id: ID, food_id: ID, text: "Reis", section: "vorrat", origin: "plan", meal_ids: [] as string[] };
    await sql`insert into shopping_item ${sql({ ...item, grams: 300, state: "bought", stock_change_id: ID, settled_at: new Date() })}`;
    await sql`insert into shopping_item ${sql({ ...item, grams: 200, state: "needed" })}`;
    await sql`insert into shopping_item ${sql({ ...item, food_id: null, state: "bought", settled_at: new Date() })}`;
    // Switched to "there or not" and back since, so nobody knows what the packages of today have to do with it.
    const [food, change, seen] = [randomUUID(), randomUUID(), randomUUID()];
    await sql`insert into food (id, household_id, name, section, tracking, kcal, protein, fat, carbs) values (${food}, ${ID}, 'Hirse', 'vorrat', 'amount', 1, 1, 1, 1)`;
    const row = { household_id: ID, food_id: food, at: new Date(), mode: "set" };
    // Said before the purchase, when it was tracked in the other way, and so no reason.
    await sql`insert into stock_change ${sql({ ...row, food_id: ID, id: seen, state: "have", reason: "check", at: new Date(0) })}`;
    await sql`update stock_change set seq = default where id = ${ID}`;
    await sql`insert into stock_change ${sql({ ...row, id: change, grams: 100, reason: "bought" })}`;
    await sql`insert into stock_change ${sql({ ...row, id: randomUUID(), state: "have", reason: "check" })}`;
    await sql`insert into stock_change ${sql({ ...row, id: randomUUID(), reason: "check" })}`;
    await sql`insert into shopping_item ${sql({ ...item, food_id: food, grams: 100, state: "bought", stock_change_id: change, settled_at: new Date() })}`;
    await older.migrateFully();
    const items = await sql`select ticked_grams, is_assumed, after_scan from shopping_item order by grams desc nulls last`;
    expect(items.map((row) => [row.ticked_grams, row.is_assumed, row.after_scan])).toEqual([[300, false, "0"], [null, false, "0"], [null, false, "0"], [null, false, "0"]]);
  } finally {
    await sql.end();
    await older.drop();
  }
});

test("foods that were remembered under a cut percentage are forgotten, and nothing else", async () => {
  const older = await createTestDatabase("drizzle", { steps: 18 });
  const sql = postgres(older.url, { max: 1 });
  try {
    await sql`insert into household (id, name) values (${ID}, 'Zuhause')`;
    await sql`insert into food (id, household_id, name, section, tracking, kcal, protein, fat, carbs) values (${ID}, ${ID}, 'Vollmilch', 'milch_eier', 'simple', 1, 1, 1, 1)`;
    // "3,5 %" was read as "5%", and "3.5 %" as it is.
    const cut = ["milch 5 fett", "joghurt 5", "magerquark 3", "milch 15 fett dose", "5 milch"];
    const whole = ["milch 3 5 fett", "milch", "mehl typ 405", "mehl typ 00", "milch 3 5 fett as written"];
    await sql`insert into food_name ${sql([...cut, ...whole].map((wording) => ({ household_id: ID, wording, food_id: ID })))}`;
    await older.migrateFully();
    const left = await sql<{ wording: string }[]>`select wording from food_name`;
    expect(left.map(({ wording }) => wording).sort()).toEqual(whole.sort());
  } finally {
    await sql.end();
    await older.drop();
  }
});

test("mineral water is no longer remembered as tap water", async () => {
  const older = await createTestDatabase("drizzle", { steps: 19 });
  const sql = postgres(older.url, { max: 1 });
  try {
    await sql`insert into household (id, name) values (${ID}, 'Zuhause')`;
    await sql`insert into food (id, source_id, name, section, tracking, kcal, protein, fat, carbs) values (${ID}, 47, 'Wasser', 'getraenke', 'simple', 0, 0, 0, 0)`;
    await sql`insert into food_name ${sql(["mineralwasser", "agua con gas", "leitungswasser kalt"].map((wording) => ({ household_id: ID, wording, food_id: ID })))}`;
    await older.migrateFully();
    expect(await sql`select wording from food_name`).toEqual([{ wording: "leitungswasser kalt" }]);
  } finally {
    await sql.end();
    await older.drop();
  }
});
