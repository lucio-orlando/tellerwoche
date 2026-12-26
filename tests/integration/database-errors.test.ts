import { inspect } from "node:util";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { signOutAction } from "@/app/(app)/actions";
import WeekPage from "@/app/(app)/page";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { household, person } from "@/db/schema/people";
import { emptyDatabase, setupAdmin, startDatabase } from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(emptyDatabase);

/** What Next.js would log if nobody caught the error, including all its fields and causes. */
async function logged(work: () => Promise<unknown>) {
  const error = await work().then(
    () => expect.fail("Expected an error"),
    (thrown: unknown) => thrown,
  );
  return { error, text: inspect(error, { depth: Infinity, showHidden: true }) };
}

async function without<T>(table: "planned_meal" | "session", work: () => Promise<T>) {
  const [name, gone] = [sql.identifier(table), sql.identifier(`${table}_gone`)];
  await db.execute(sql`alter table ${name} rename to ${gone}`);
  try {
    return await work();
  } finally {
    await db.execute(sql`alter table ${gone} rename to ${name}`);
  }
}

test("an uncaught error in a page or action names the problem, but no parameters", async () => {
  const browser = new Browser();
  const { householdId, sessionId } = await setupAdmin(browser);
  // Otherwise the page leads to the welcome instead.
  await db.update(person).set({ goalsVisible: false });
  const page = await without("planned_meal", () => logged(() => browser.run(() => WeekPage({ searchParams: Promise.resolve({}) }))));
  expect(page.text).toContain('relation "planned_meal" does not exist');
  expect(page.text).not.toContain(householdId);

  const action = await without("session", () => logged(() => browser.run(signOutAction)));
  expect(action.text).toContain('relation "session" does not exist');
  expect(action.text).not.toContain(sessionId);
});

test("the driver's code and constraint stay usable, its details do not", async () => {
  const email = "private@example.ch";
  const insert = () => db.insert(user).values({ email, passwordHash: "private hash" });
  await insert();
  const { error, text } = await logged(insert);
  expect(error).toMatchObject({ code: "23505", constraint: "user_email_unique" });
  expect(text).not.toContain("private");
  // The same inside a transaction.
  const inside = await logged(() => db.transaction((tx) => tx.insert(user).values({ email, passwordHash: "private hash" })));
  expect(inside.error).toMatchObject({ code: "23505" });
  expect(inside.text).not.toContain("private");
});

test("an error caught inside a transaction does not come back with its values", async () => {
  const email = "private@example.ch";
  await db.insert(user).values({ email, passwordHash: "private hash" });
  type Executor = Pick<typeof db, "insert">;
  const insertAgain = (tx: Executor) =>
    tx
      .insert(user)
      .values({ email, passwordHash: "private hash" })
      .catch(() => {});

  // PostgreSQL has given up the transaction by then, so the driver reports the error once more.
  const outer = await logged(() => db.transaction(insertAgain));
  const nested = await logged(() => db.transaction((tx) => tx.transaction(insertAgain)));
  for (const { error, text } of [outer, nested]) {
    expect(error).toMatchObject({ name: "DatabaseError", code: "23505", constraint: "user_email_unique" });
    expect(text).not.toContain("private");
  }
});

test("errors of the app itself pass through a transaction unchanged", async () => {
  const own = new Error("own");
  await expect(db.transaction(() => Promise.reject(own))).rejects.toBe(own);
});

test("a value the database cannot read is not repeated", async () => {
  const { error, text } = await logged(() => db.execute(sql`select ${"private goal"}::uuid`));
  expect(error).toMatchObject({ code: "22P02" });
  expect(text).not.toContain("private");
  await db.insert(household).values({ name: "Still works" });
});
