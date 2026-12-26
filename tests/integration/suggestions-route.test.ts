import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { POST } from "@/app/(app)/plan/vorschlaege/route";
import { addDays, todayInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { createFood } from "@/server/foods";
import { recordChange } from "@/server/stock";
import { emptyDatabase, setupAdmin, startDatabase } from "./auth-helpers";
import { Browser } from "./browser";
import { grams, newDish } from "./plan-helpers";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
let browser: Browser;
let anna: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  browser = new Browser();
  anna = await setupAdmin(browser);
});

const ask = async (body: string, { by = browser, length = String(body.length) as string | null } = {}) => {
  const headers: Record<string, string> = length === null ? {} : { "content-length": length };
  const response = await by.run(() => POST(new Request("http://localhost:3000/plan/vorschlaege", { method: "POST", body, headers })));
  return [response.status, await response.json()];
};
const TOMORROW = { date: addDays(todayInZurich(), 1), slot: "abendessen" };

test("answers with what stands out", async () => {
  expect(await ask(JSON.stringify(TOMORROW))).toEqual([200, []]);
  const rice = await createFood(anna, { name: "Reis", section: "vorrat", per100g: { kcal: 350, protein: 7, fat: 1, carbs: 78 } });
  await newDish(anna, [grams(200, rice)], { title: "Reis" });
  await recordChange(anna, { reason: "check", foodId: rice, grams: 500 });
  const table = { eaters: [anna.personId], guests: 0, servingsToCook: 5 };
  expect(await ask(JSON.stringify({ ...TOMORROW, table }))).toMatchObject([200, [{ recipe: { title: "Reis" }, reasons: [{ kind: "atHome" }] }]]);
  expect(await ask(JSON.stringify({ ...TOMORROW, table: { ...table, servingsToCook: 6 } }))).toEqual([200, []]);
});

test("only for members, and only what can be understood", async () => {
  expect(await ask(JSON.stringify(TOMORROW), { by: new Browser() })).toEqual([401, null]);
  for (const wrong of ["{", "null", JSON.stringify({ ...TOMORROW, slot: "brunch" }), JSON.stringify({ ...TOMORROW, date: "2020-01-01" }), JSON.stringify({ ...TOMORROW, insteadOf: "x" })]) {
    expect(await ask(wrong)).toEqual([400, null]);
  }
  for (const length of [null, "60000"]) expect(await ask(JSON.stringify(TOMORROW), { length })).toEqual([413, null]);
});
