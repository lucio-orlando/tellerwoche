import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { addDays } from "@/domain/dates";
import type { MealStatus, Slot } from "@/domain/meal";
import { recordChange, setTracking } from "@/server/stock";
import { startDatabase } from "./auth-helpers";
import { mark, plan } from "./plan-helpers";
import { clock, gramsOf, newKitchen } from "./stock-helpers";

// What somebody reads about the stock after marking a meal has to be true.

const TODAY = "2026-12-30";

let database: Awaited<ReturnType<typeof startDatabase>>;
let kitchen: Awaited<ReturnType<typeof newKitchen>>;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock(TODAY, "08:00");
  await db.delete(household);
  kitchen = await newKitchen();
  return () => void vi.useRealTimers();
});

const dish = (slot: Slot, date = TODAY) => plan(kitchen.home, { date, slot, recipeId: kitchen.dish, eaters: [kitchen.anna, kitchen.beat] });
const count = (grams: number) => recordChange(kitchen.home, { reason: "check", foodId: kitchen.rice, grams });
/** What the answer says about the stock, and how much rice there really is then. The dish needs 200 g. */
async function after(id: string, status: MealStatus) {
  const { stock } = await mark(kitchen.home, id, status);
  return [stock, await gramsOf(kitchen.home, kitchen.rice)];
}

test("a dinner takes its food off the stock and gives it back", async () => {
  await count(500);
  const id = await dish("abendessen");
  expect(await after(id, "cooked")).toEqual(["used", 300]);
  expect(await after(id, "planned")).toEqual(["gaveBack", 500]);
  expect(await after(id, "skipped")).toEqual([undefined, 500]);
  expect(await after(id, "cooked")).toEqual(["used", 300]);
  expect(await after(id, "skipped")).toEqual(["gaveBack", 500]);
});

test("a lunch that is over stays eaten when it is only planned again", async () => {
  await count(500);
  const id = await dish("mittagessen");
  clock(TODAY, "12:00");
  await mark(kitchen.home, id, "cooked");
  clock(TODAY, "15:00");
  expect(await after(id, "planned")).toEqual([undefined, 300]);
  expect(await after(id, "cooked")).toEqual([undefined, 300]);
});

test("a lunch that is over and was never marked gives its food back when it was skipped", async () => {
  await count(500);
  const id = await dish("mittagessen");
  clock(TODAY, "15:00");
  expect(await after(id, "skipped")).toEqual(["gaveBack", 500]);
  expect(await after(id, "planned")).toEqual(["used", 300]);
});

test("a dinner of yesterday gives its food back when it was skipped", async () => {
  await count(500);
  const id = await dish("abendessen");
  clock(addDays(TODAY, 1), "09:00");
  expect(await gramsOf(kitchen.home, kitchen.rice)).toBe(300);
  expect(await after(id, "skipped")).toEqual(["gaveBack", 500]);
});

test("whoever has counted the food since is right", async () => {
  await count(500);
  const id = await dish("abendessen");
  await mark(kitchen.home, id, "cooked");
  clock(TODAY, "09:00");
  await count(320);
  expect(await after(id, "skipped")).toEqual([undefined, 320]);
});

test("what was never in stock is neither used nor given back", async () => {
  const id = await dish("abendessen");
  expect(await after(id, "cooked")).toEqual([undefined, 0]);
  expect(await after(id, "skipped")).toEqual([undefined, 0]);
});

test("a food without amounts says nothing", async () => {
  for (const foodId of [kitchen.rice, kitchen.chicken]) await setTracking(kitchen.home, foodId, "simple");
  await recordChange(kitchen.home, { reason: "check", foodId: kitchen.rice, state: "have" });
  const id = await dish("abendessen");
  expect(await after(id, "cooked")).toEqual([undefined, 0]);
});

test("the same status twice changes nothing", async () => {
  await count(500);
  const id = await dish("abendessen");
  await mark(kitchen.home, id, "cooked");
  expect(await after(id, "cooked")).toEqual([undefined, 300]);
});
