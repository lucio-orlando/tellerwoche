import { inspect } from "node:util";
import { eq, sql } from "drizzle-orm";
import { PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household, person } from "@/db/schema/people";
import { shoppingItem, shoppingList, shoppingOp } from "@/db/schema/shopping";
import { addDays, timeInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { createFood, savePortion, updateFoodPrefs } from "@/server/foods";
import { changeList } from "@/server/list-change";
import { deleteMeal, saveMeal } from "@/server/plan";
import { takeBackScan } from "@/server/purchases";
import { changeRange, createList, getActiveList, getClosedLists, getList, getMealDays, NewListNeededError } from "@/server/shopping";
import { changeProduct, getProducts, type ProductView } from "@/server/products";
import { answerQuickCheck, getQuickCheck } from "@/server/quick-check";
import { applyItemOp, ListFullError } from "@/server/shopping-ops";
import { getStock, recordChange, setTracking, voidChange } from "@/server/stock";
import { startDatabase, whileLocked } from "./auth-helpers";
import { activeList, addItem, expectRight, itemsOn, newList, read, readList, removeItem, setItem, shown } from "./list-helpers";
import { grams, line, mark, newDish, newHousehold, newPerson, plan } from "./plan-helpers";
import { scanPackage } from "./scan-helpers";
import { clock, gramsOf, ledgerOf } from "./stock-helpers";

// A Wednesday
const TODAY = "2026-12-30";
const day = (days: number) => addDays(TODAY, days);
const SUNDAY = day(4);

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let anna: string;
let rice: string;
let chicken: string;
let milk: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  await db.delete(household);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  anna = home.personId;
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  rice = await createFood(home, { name: "Reis", section: "vorrat", per100g });
  chicken = await createFood(home, { name: "Poulet", section: "fleisch_fisch", per100g });
  milk = await createFood(home, { name: "Milch", section: "milch_eier", per100g });
  return () => void vi.useRealTimers();
});

const check = (foodId: string, amount: number) => recordChange(home, { reason: "check", foodId, grams: amount });
const say = (foodId: string, state: "have" | "low" | "out") => recordChange(home, { reason: "check", foodId, state });
/** A single food for Anna, for one meal. */
const eat = (foodId: string, amount: number, date = day(1), change: { id?: string; version?: number } = {}) =>
  saveMeal(home, { type: "food", date, slot: "abendessen", foodId, gramsByPerson: { [anna]: amount }, ...change });
const cook = async (lines: Parameters<typeof newDish>[1], date = day(1), title?: string) =>
  plan(home, { date, recipeId: await newDish(home, lines, { servings: 1, ...(title && { title }) }), eaters: [anna] });
const start = (endDate = SUNDAY, carryOver = true) => newList(home, endDate, carryOver);
const idOf = async (text: string, state = "needed") => {
  const found = (await shown(home)).items.find((item) => item.text === text && item.state === state);
  if (!found) throw new Error(`${text} is not ${state}`);
  return found.id;
};
const tick = async (text: string) => setItem(home, await idOf(text), "bought");
const riceOnly = async () => (await readList(home)).filter((text) => text.startsWith("Reis"));
const stock = async (foodId: string) => (await getStock(home, [foodId])).get(foodId)!;
async function countQueries(work: () => Promise<unknown>): Promise<number> {
  const queries = vi.spyOn(PostgresJsPreparedQuery.prototype, "execute");
  try {
    await work();
    return queries.mock.calls.length;
  } finally {
    queries.mockRestore();
  }
}

describe("what is on the list", () => {
  test("one item for a food of two recipes, with both meals", async () => {
    const meals = [await cook([grams(200, rice)], day(2), "Pilaw"), await cook([grams(300, rice)], day(1), "Risotto")];
    await start();
    const list = await shown(home);
    expect(list).toMatchObject({ startDate: TODAY, endDate: SUNDAY });
    expect(list.items).toEqual([
      {
        id: expect.any(String), row: expect.any(String), foodId: rice, text: "Reis", grams: 500, plannedGrams: null, section: "vorrat", state: "needed", origin: "plan",
        mealIds: meals.toSorted(), portions: [], atHome: { grams: 0, state: null, doubtful: true, confirmedAt: null }, isExtra: false, settled: null, isCorrected: false,
      },
    ]);
    expect(list.meals).toEqual([
      { id: meals[1], date: day(1), slot: "abendessen", title: "Risotto" },
      { id: meals[0], date: day(2), slot: "abendessen", title: "Pilaw" },
    ]);
  });

  test("only what is missing until the last day, also for a meal before the first", async () => {
    await check(rice, 200);
    await eat(rice, 500, SUNDAY);
    await eat(rice, 1000, day(5));
    await start();
    expect(await readList(home)).toEqual(["Reis 300"]);
    await start(day(8));
    await eat(rice, 50, TODAY);
    expect(await shown(home)).toMatchObject({ startDate: day(5) });
    expect(await readList(home)).toEqual(["Reis 1350"]);
  });

  test("exact amounts, whatever was added up", async () => {
    await check(rice, 1000);
    await cook([grams(1000 / 3, rice), grams(1000 / 3, rice), grams(1000 / 3, rice), grams(0.7, rice), grams(0.5, chicken)]);
    await start();
    // Less than 1 g of 1000 is nothing to buy, but half a gram of half a gram is.
    expect(await readList(home)).toEqual(["Poulet 0.5"]);
    await check(rice, 100.05);
    expect(await readList(home)).toEqual(["Poulet 0.5", "Reis 900.65"]);
  });

  test("a simply tracked food that a meal needs, unless it is there, and a regular one that is low", async () => {
    await start();
    expect(await readList(home)).toEqual([]);
    const meal = await cook([grams(20, milk)]);
    expect(await readList(home)).toEqual(["Milch"]);
    for (const [state, listed] of [["have", []], ["low", ["Milch"]], ["out", ["Milch"]], ["have", []]] as const) {
      await say(milk, state);
      expect(await readList(home), state).toEqual(listed);
    }
    await say(milk, "low");
    await deleteMeal(home, meal, { version: 1, withLeftovers: false });
    expect(await readList(home)).toEqual([]);
    await updateFoodPrefs(home, milk, { regular: true });
    expect((await shown(home)).items).toMatchObject([{ text: "Milch", grams: null, mealIds: [] }]);
  });

  test("how much the plan needs of a food without an amount, in whole pieces if it has any", async () => {
    await setTracking(home, chicken, "simple");
    await savePortion(home, chicken, "stueck", 150);
    await cook([grams(200, chicken), grams(100, milk)], day(1));
    await cook([grams(250, milk)], day(2));
    await start();
    const { items } = await shown(home);
    expect(items).toMatchObject([
      { text: "Poulet", grams: null, plannedGrams: 300 }, { text: "Milch", grams: null, plannedGrams: 350 },
    ]);
    await setItem(home, await idOf("Milch"), "bought");
    expect(await stock(milk)).toMatchObject({ state: "have", grams: 0 });
    await cook([grams(700, milk)], day(3));
    expect((await shown(home)).items).toMatchObject([{ text: "Poulet" }, { text: "Milch", state: "bought", plannedGrams: 350 }]);
  });

  test("a regular food that is used up, by its last package, its pack, its piece or 500 g", async () => {
    await start();
    await updateFoodPrefs(home, rice, { regular: true });
    expect(await readList(home)).toEqual([]);
    await check(rice, 0);
    expect(await readList(home)).toEqual(["Reis 500"]);
    await savePortion(home, rice, "stueck", 80);
    expect(await readList(home)).toEqual(["Reis 80"]);
    // In whole pieces
    await savePortion(home, rice, "packung", 880);
    expect(await readList(home)).toEqual(["Reis 880"]);
    await scanPackage(home, rice, 400);
    const scan = await scanPackage(home, rice, 720);
    expect(await readList(home)).toEqual(["Reis 400 bought"]);
    // A ticked purchase can be a small rest, so it says nothing about the package.
    await recordChange(home, { reason: "bought", foodId: rice, grams: 30 });
    await check(rice, 0);
    expect((await readList(home)).toSorted()).toEqual(["Reis 400 bought", "Reis 720"]);
    await takeBackScan(home, scan);
    expect((await readList(home)).toSorted()).toEqual(["Reis 400", "Reis 400 bought"]);
  });

  test("a regular food by what its last package weighs now, after somebody has put the product right", async () => {
    await start();
    await updateFoodPrefs(home, rice, { regular: true });
    await scanPackage(home, rice, 50);
    await check(rice, 0);
    const listed = async () => (await itemsOn((await activeList(home))!.id)).filter(({ state }) => state === "needed").map(({ grams }) => grams);
    expect(await listed()).toEqual([50]);
    const put = async (more: { grams: number; foodId: string }) => {
      const [{ id, version, name }] = (await getProducts(home)) as [ProductView];
      await changeProduct(home, { id, version, name, ...more });
      await check(rice, 0);
    };
    await put({ grams: 750, foodId: rice });
    expect(await listed()).toEqual([750]);
    // It turned out to be a package of something else, so it says nothing about rice.
    await put({ grams: 900, foodId: chicken });
    expect(await listed()).toEqual([500]);
  });

  test("lines without a weight, each on its own and as the recipe has them", async () => {
    await cook([line("Salz"), line("1 Bund Reis", { foodId: rice }), line("Backpapier", { status: "ignored" })], day(1), "Eins");
    await cook([line("Salz")], day(2), "Zwei");
    await start();
    expect(await readList(home)).toEqual(["1 Bund Reis", "Salz", "Salz"]);
    for (const { foodId, grams: amount, mealIds } of (await shown(home)).items) {
      expect([foodId, amount, mealIds.length]).toEqual([null, null, 1]);
    }
    await tick("Salz");
    expect((await readList(home)).toSorted()).toEqual(["1 Bund Reis", "Salz", "Salz bought"]);
    expect(await ledgerOf(home)).toEqual([]);
    await start(day(8));
    expect(await readList(home)).toEqual(["1 Bund Reis", "Salz"]);
  });

  test("in the order of the shop, with the household's own names and weights", async () => {
    await updateFoodPrefs(home, chicken, { displayName: "Güggeli" });
    await savePortion(home, chicken, "stueck", 1200);
    await cook([grams(5, rice), grams(5, chicken), grams(5, milk)]);
    await start();
    await addItem(home, (await shown(home)).id, "Kerzen");
    expect(await readList(home)).toEqual(["Güggeli 1200", "Milch", "Reis 5", "Kerzen"]);
    expect((await shown(home)).items[0]!.portions).toEqual([{ unit: "stueck", grams: 1200 }]);
    await eat(chicken, 5, day(2));
    expect((await shown(home)).meals.map(({ title }) => title)).toEqual(["Reispfanne", "Güggeli"]);
  });

  test("no settings, packages or purchases of the neighbours, for a food that both have", async () => {
    const values = { sourceId: 1, name: "Hirse", section: "vorrat", tracking: "amount", kcal: 1, protein: 1, fat: 1, carbs: 1 } as const;
    const [millet] = await db.insert(food).values(values).returning();
    try {
      await start();
      await updateFoodPrefs(neighbours, millet!.id, { regular: true, displayName: "Fremd" });
      await scanPackage(neighbours, millet!.id, 750);
      await check(millet!.id, 0);
      expect(await readList(home)).toEqual([]);
      await updateFoodPrefs(home, millet!.id, { regular: true });
      expect(await readList(home)).toEqual(["Hirse 500"]);
    } finally {
      await db.delete(household);
      await db.delete(food).where(eq(food.id, millet!.id));
    }
  });

  test("nothing for a household that never had a list, and nothing of the neighbours", async () => {
    await eat(rice, 500);
    expect(await getActiveList(home)).toBeNull();
    await start();
    expect(await getActiveList(neighbours)).toBeNull();
    await newList(neighbours, SUNDAY);
    expect(await readList(neighbours)).toEqual([]);
  });
});

describe("a changed plan", () => {
  test("keeps what was bought, adds only the extra, and takes nothing back", async () => {
    const id = await eat(rice, 500);
    await start();
    const bought = await idOf("Reis");
    await setItem(home, bought, "bought");
    await eat(rice, 700, day(1), { id, version: 1 });
    expect((await readList(home)).toSorted()).toEqual(["Reis 200", "Reis 500 bought"]);
    await eat(rice, 500.5, day(1), { id, version: 2 });
    expect(await readList(home)).toEqual(["Reis 500 bought"]);
    await eat(rice, 300, day(1), { id, version: 3 });
    expect((await shown(home)).items).toMatchObject([{ id: bought, grams: 500, state: "bought" }]);
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test("keeps the ID of an open item, and of manual ones everything", async () => {
    await eat(rice, 500);
    const listId = await start();
    await addItem(home, listId, "Kerzen");
    const before = await itemsOn(listId);
    await eat(rice, 100, day(2));
    const after = await itemsOn(listId);
    expect(after.map(({ id }) => id)).toEqual(before.map(({ id }) => id));
    expect(after[0]).toEqual(before[0]);
    expect(after[1]).toMatchObject({ grams: 600 });
  });

  test("on a day that a closed list covered shows on the active one by itself", async () => {
    const id = await eat(rice, 500, day(2));
    await start(day(3));
    await tick("Reis");
    await start(day(9));
    expect(await readList(home)).toEqual([]);
    await eat(rice, 650, day(2), { id, version: 1 });
    expect(await readList(home)).toEqual(["Reis 150"]);
  });

  test("a meal that is skipped or cooked leaves the list, and comes back with it", async () => {
    await check(rice, 100);
    const id = await eat(rice, 500);
    await start();
    for (const [status, listed] of [["skipped", []], ["planned", ["Reis 400"]], ["cooked", []], ["planned", ["Reis 400"]]] as const) {
      await mark(home, id, status);
      expect(await readList(home), status).toEqual(listed);
    }
  });
});

describe("ticking", () => {
  beforeEach(async () => {
    await cook([grams(500, rice), grams(20, milk), line("Salz")]);
    await start();
  });

  test("many times leaves the stock as if nothing had happened", async () => {
    await check(rice, 200);
    expect(await readList(home)).toEqual(["Milch", "Reis 300", "Salz"]);
    const before = await getStock(home, [rice, milk]);
    const items = (await shown(home)).items;
    for (let i = 0; i < 4; i++) {
      for (const state of ["bought", "have", "needed"] as const) {
        for (const { id } of items) expect(await setItem(home, id, state)).toBe("applied");
        if (state === "needed") continue;
        expect(await gramsOf(home, rice)).toBe(500);
        expect(await stock(milk)).toMatchObject({ state: "have", doubtful: false });
        expect((await shown(home)).items.map((item) => item.state)).toEqual([state, state, state]);
      }
      expect(await getStock(home, [rice, milk])).toEqual(before);
      expect((await shown(home)).items).toEqual(items);
    }
  });

  test("on doubtful stock starts it anew, and gives the old doubt back", async () => {
    await check(rice, 200);
    clock(day(14), "12:00");
    await eat(rice, 500, day(15));
    await start(day(20));
    const before = await stock(rice);
    expect(before.doubtful).toBe(true);
    await tick("Reis");
    expect(await stock(rice)).toMatchObject({ grams: 500, doubtful: false });
    await setItem(home, await idOf("Reis", "bought"), "needed");
    expect(await stock(rice)).toEqual(before);
    expect(await readList(home)).toEqual(["Reis 500"]);
  });

  test("the same state again, by somebody else, buys nothing more", async () => {
    const id = await idOf("Reis");
    expect([await setItem(home, id, "bought"), await setItem(home, id, "bought")]).toEqual(["applied", "applied"]);
    expect(await gramsOf(home, rice)).toBe(500);
    expect(await ledgerOf(home)).toHaveLength(1);
  });

  test("books what the person has seen, whatever the plan needs by now", async () => {
    await check(rice, 200);
    const id = await idOf("Reis");
    await eat(rice, 500, day(2));
    expect(await setItem(home, id, "bought", { grams: 300 })).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(500);
    expect((await riceOnly()).toSorted()).toEqual(["Reis 300 bought", "Reis 500"]);
    await setItem(home, id, "needed");
    expect(await gramsOf(home, rice)).toBe(200);
    expect(await riceOnly()).toEqual(["Reis 800"]);
  });

  test.each([[1000, []], [499.8, []], [120, ["Reis 380"]]])("books %d g as well if somebody enters that", async (grams, open) => {
    const id = await idOf("Reis");
    await setItem(home, id, "bought", { grams });
    expect(await gramsOf(home, rice)).toBe(grams);
    expect((await riceOnly()).toSorted()).toEqual([...open, `Reis ${grams} bought`].toSorted());
    // Somebody else has bought it already, so another amount is no second purchase, and the answer says so.
    const before = await itemsOn((await shown(home)).id);
    const opId = crypto.randomUUID();
    expect(await setItem(home, id, "bought", { grams: 700, opId })).toBe("rejected: already_settled");
    expect(await itemsOn((await shown(home)).id)).toEqual(before);
    expect(await setItem(home, id, "bought", { grams, opId })).toBe("applied");
    expect(await setItem(home, id, "bought", { grams: 700, opId })).toBe("duplicate");
    expect(await gramsOf(home, rice)).toBe(grams);
    await setItem(home, id, "needed");
    expect(await gramsOf(home, rice)).toBe(0);
    await expectRight(home);
  });

  test("'have it' confirms the amount on the screen beside what is known", async () => {
    await check(rice, 200);
    const id = await idOf("Reis");
    await eat(rice, 400, day(2));
    await setItem(home, id, "have", { grams: 300 });
    expect(await gramsOf(home, rice)).toBe(500);
    expect((await ledgerOf(home)).at(-1)).toMatchObject({ reason: "check", mode: "set", grams: 500 });
    expect((await riceOnly()).toSorted()).toEqual(["Reis 300 have", "Reis 400"]);
    await setItem(home, id, "bought", { grams: 1000 });
    expect(await gramsOf(home, rice)).toBe(1200);
    await setItem(home, id, "needed");
    expect(await gramsOf(home, rice)).toBe(200);
  });

  test("'have it' counts nothing that is doubtful", async () => {
    await check(rice, 200);
    clock(day(14), "12:00");
    await eat(rice, 500, day(15));
    await start(day(20));
    await setItem(home, await idOf("Reis"), "have");
    expect(await stock(rice)).toMatchObject({ grams: 500, doubtful: false });
  });

  test("with an amount that cannot be is rejected, and changes nothing", async () => {
    const id = await idOf("Reis");
    const listId = (await shown(home)).id;
    const before = await itemsOn(listId);
    for (const state of ["bought", "have"] as const) {
      for (const grams of [0, -5, 10_000_001, 1e300, NaN, Infinity]) {
        expect(await setItem(home, id, state, { grams }), `${state} ${grams}`).toBe("rejected: grams");
      }
    }
    expect([await itemsOn(listId), await ledgerOf(home)]).toEqual([before, []]);
    // Nor can both together be more than that.
    await check(rice, 200);
    expect(await setItem(home, id, "have", { grams: 9_999_900 })).toBe("rejected: grams");
    expect(await setItem(home, id, "bought", { grams: 10_000_000 })).toBe("applied");
  });

  test("takes no amount for what is on the list without one", async () => {
    await addItem(home, (await shown(home)).id, "Kerzen");
    for (const text of ["Milch", "Salz", "Kerzen"]) {
      expect(await setItem(home, await idOf(text), "bought", { grams: 700 }), text).toBe("applied");
    }
    expect(await readList(home)).toEqual(["Milch bought", "Reis 500", "Kerzen bought", "Salz bought"]);
    expect(await ledgerOf(home)).toMatchObject([{ foodId: milk, grams: null, state: "have" }]);
  });

  test("after unticking, one open item is left, also if the plan had grown meanwhile", async () => {
    const id = await idOf("Reis");
    await setItem(home, id, "bought");
    await eat(rice, 100, day(2));
    expect((await riceOnly()).toSorted()).toEqual(["Reis 100", "Reis 500 bought"]);
    const extra = await idOf("Reis");
    await setItem(home, id, "needed");
    expect(await riceOnly()).toEqual(["Reis 600"]);
    await expectRight(home);
    // One of the two is gone, and whoever taps on it now changes nothing.
    const left = await idOf("Reis");
    const listId = (await shown(home)).id;
    const before = await itemsOn(listId);
    expect(await setItem(home, left === id ? extra : id, "bought")).toBe("rejected: gone");
    expect(await itemsOn(listId)).toEqual(before);
    expect(await setItem(home, left, "bought")).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(600);
  });

  test.each(["bought", "have"] as const)("the first of two that are settled is open again after unticking it, the second %s", async (state) => {
    const id = await idOf("Reis");
    await setItem(home, id, "bought", { grams: 300 });
    const second = await idOf("Reis");
    await setItem(home, second, state);
    expect(await gramsOf(home, rice)).toBe(500);
    await setItem(home, id, "needed");
    expect(await stock(rice)).toMatchObject({ grams: 200, doubtful: false });
    expect((await riceOnly()).toSorted()).toEqual([`Reis 200 ${state}`, "Reis 300"].toSorted());
    // The second one has still booked its own amount, and gives back that.
    await setItem(home, second, "needed");
    expect(await gramsOf(home, rice)).toBe(0);
    expect(await riceOnly()).toEqual(["Reis 500"]);
    await expectRight(home);
  });

  test("a scan beside a tick that is taken back is still there, and sure", async () => {
    await eat(rice, 2000, day(2));
    const id = await idOf("Reis");
    await setItem(home, id, "bought", { grams: 300 });
    const scan = await recordChange(home, { reason: "scan", foodId: rice, grams: 1000 });
    await setItem(home, id, "needed");
    expect(await stock(rice)).toMatchObject({ grams: 1000, doubtful: false });
    expect(await riceOnly()).toEqual(["Reis 1500"]);
    await setItem(home, await idOf("Reis"), "bought", { grams: 300 });
    expect(await stock(rice)).toMatchObject({ grams: 1300, doubtful: false });
    // It was written anew meanwhile, and its ID from the first time is still the right one.
    await voidChange(home, scan);
    expect(await gramsOf(home, rice)).toBe(300);
    await voidChange(home, scan);
    expect(await gramsOf(home, rice)).toBe(300);
    await expectRight(home);
  });

  test("a tick that was written anew is undone by the ID that it had before", async () => {
    const first = await idOf("Reis");
    await setItem(home, first, "bought", { grams: 100 });
    const second = await idOf("Reis");
    await setItem(home, second, "have", { grams: 200 });
    const change = (await ledgerOf(home)).at(-1)!;
    await setItem(home, first, "needed");
    const rows = await ledgerOf(home);
    expect(rows.find(({ id }) => id === change.id)).toMatchObject({ grams: 200, voidedAt: null, at: change.at });
    // What it said before can still be read.
    expect(rows.filter(({ voidedAt }) => voidedAt).map(({ grams }) => grams)).toEqual([100, 300]);
    await voidChange(home, change.id);
    expect(await gramsOf(home, rice)).toBe(0);
    expect(await riceOnly()).toEqual(["Reis 500"]);
  });

  test("a purchase or find that is undone with the stock leaves the item open, and only that", async () => {
    for (const state of ["bought", "have"] as const) {
      const id = await idOf("Reis");
      await setItem(home, id, state);
      await voidChange(home, (await ledgerOf(home)).at(-1)!.id);
      expect((await shown(home)).items.filter(({ text }) => text === "Reis")).toMatchObject([{ id, grams: 500, state: "needed" }]);
      expect(await gramsOf(home, rice)).toBe(0);
    }
    await tick("Milch");
    await voidChange(home, (await ledgerOf(home)).at(-1)!.id);
    expect(await readList(home)).toEqual(["Milch", "Reis 500", "Salz"]);
  });

  test("a manual item changes no stock", async () => {
    await addItem(home, (await shown(home)).id, "Reis");
    const manual = (await shown(home)).items.find(({ origin }) => origin === "manual")!;
    for (const state of ["bought", "have", "needed", "bought"] as const) await setItem(home, manual.id, state);
    expect(await ledgerOf(home)).toEqual([]);
    expect((await readList(home)).toSorted()).toEqual(["Milch", "Reis 500", "Reis bought", "Salz"]);
  });

  test("a food that was switched since", async () => {
    await tick("Reis");
    await setTracking(home, rice, "simple");
    await setItem(home, await idOf("Reis", "bought"), "needed");
    await expectRight(home);
    await setTracking(home, rice, "amount");
    await expectRight(home);
    // On the screen, it has no amount yet.
    const old = await idOf("Milch");
    await setTracking(home, milk, "amount");
    const { grams: needed } = (await shown(home)).items.find(({ id }) => id === old)!;
    expect(await setItem(home, old, "bought", { grams: null })).toBe("applied");
    expect(await gramsOf(home, milk)).toBe(needed);
    await expectRight(home);
  });
});

describe("food that is counted in pieces", () => {
  let leek: string;
  beforeEach(async () => {
    leek = await createFood(home, { name: "Lauch", section: "gemuese_fruechte", per100g: { kcal: 30, protein: 2, fat: 0, carbs: 5 } });
    await savePortion(home, leek, "stueck", 100);
  });

  test("is on the list in whole pieces, and a tick books these", async () => {
    await eat(leek, 250);
    await start();
    expect(await readList(home)).toEqual(["Lauch 300"]);
    await tick("Lauch");
    expect(await readList(home)).toEqual(["Lauch 300 bought"]);
    expect(await gramsOf(home, leek)).toBe(300);
    await setItem(home, await idOf("Lauch", "bought"), "needed");
    expect(await readList(home)).toEqual(["Lauch 300"]);
    expect(await gramsOf(home, leek)).toBe(0);
    await expectRight(home);
  });

  test("comes to no second piece for the bit that is missing after the tick", async () => {
    await eat(leek, 210);
    await start();
    expect(await readList(home)).toEqual(["Lauch 210"]);
    await tick("Lauch");
    expect(await readList(home)).toEqual(["Lauch 210 bought"]);
    await expectRight(home);
    // Nor does the next list ask for it.
    await start();
    expect(await readList(home)).toEqual([]);
  });

  test("is used up by the meal that it was bought for, and nobody is asked about it", async () => {
    await eat(leek, 420);
    await start();
    await savePortion(home, leek, "stueck", 200);
    expect((await shown(home)).items).toMatchObject([{ text: "Lauch", grams: 420 }]);
    await tick("Lauch");
    clock(day(2), "09:00");
    expect(await stock(leek)).toMatchObject({ grams: 0, doubtful: false });
    expect(await getQuickCheck(home, { endDate: SUNDAY })).toEqual([]);
  });

  test("comes to one piece if a recipe needs a tenth of it", async () => {
    await eat(leek, 10);
    await start();
    expect(await readList(home)).toEqual(["Lauch 100"]);
    await tick("Lauch");
    expect(await readList(home)).toEqual(["Lauch 100 bought"]);
  });

  test("is added up over all meals first, and rounded once", async () => {
    await eat(leek, 50);
    await eat(leek, 50, day(2));
    await eat(leek, 105, day(3));
    await start();
    expect(await readList(home)).toEqual(["Lauch 205"]);
  });

  test("that is needed again uses up what was left of the last piece", async () => {
    await eat(leek, 250);
    await start();
    await tick("Lauch");
    await eat(leek, 50, day(2));
    expect(await readList(home)).toEqual(["Lauch 300 bought"]);
    await eat(leek, 40, day(3));
    expect((await readList(home)).toSorted()).toEqual(["Lauch 100", "Lauch 300 bought"]);
    await expectRight(home);
  });

  test("keeps the amount that a person says, to the gram", async () => {
    await eat(leek, 250);
    await start();
    await setItem(home, await idOf("Lauch"), "bought", { grams: 180 });
    expect((await readList(home)).toSorted()).toEqual(["Lauch 100", "Lauch 180 bought"]);
    expect(await gramsOf(home, leek)).toBe(180);
  });

  test.each(["bought", "have"] as const)("is %s in the amount on the list if a request names none", async (state) => {
    await eat(leek, 250);
    await start();
    const id = await idOf("Lauch");
    expect(await setItem(home, id, state, { grams: null })).toBe("applied");
    expect(await gramsOf(home, leek)).toBe(300);
    // Another phone says the same, with or without the amount.
    expect(await setItem(home, id, state, { grams: null })).toBe("applied");
    expect(await setItem(home, id, state, { grams: 300 })).toBe("applied");
    expect(await gramsOf(home, leek)).toBe(300);
  });

  test("is booked in the amount of the active list if an old phone names none", async () => {
    await eat(leek, 250);
    await start();
    const old = await idOf("Lauch");
    await start();
    await eat(leek, 100, day(2));
    expect(await setItem(home, old, "bought", { grams: null })).toBe("applied");
    expect(await readList(home)).toEqual(["Lauch 400 bought"]);
  });
});

describe("a repeated request", () => {
  const opId = crypto.randomUUID();

  test("does nothing, whatever happened in between", async () => {
    await eat(rice, 500);
    await start();
    const id = await idOf("Reis");
    expect(await setItem(home, id, "bought", { opId })).toBe("applied");
    expect(await setItem(home, id, "bought", { opId: opId.toUpperCase() })).toBe("duplicate");
    await setItem(home, id, "needed");
    expect(await setItem(home, id, "bought", { opId })).toBe("duplicate");
    expect(await readList(home)).toEqual(["Reis 500"]);
    expect(await gramsOf(home, rice)).toBe(0);
  });

  test("counts if the first attempt has failed, and that one left nothing behind", async () => {
    await eat(rice, 500);
    const listId = await start();
    const id = await idOf("Reis");
    const before = await itemsOn(listId);
    // The calculation ends with it, so the purchase and the tick are written by then.
    await db.execute(sql`alter table shopping_list add constraint broken check (false) not valid`);
    await expect(setItem(home, id, "bought", { opId })).rejects.toMatchObject({ constraint: "broken" });
    await expect(check(rice, 5)).rejects.toMatchObject({ constraint: "broken" });
    await expect(eat(rice, 5)).rejects.toMatchObject({ constraint: "broken" });
    await db.execute(sql`alter table shopping_list drop constraint broken`);
    expect([await ledgerOf(home), await itemsOn(listId)]).toEqual([[], before]);
    await expectRight(home);
    expect(await setItem(home, id, "bought", { opId })).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test("counts if the first one was rejected", async () => {
    await eat(rice, 500);
    await start();
    expect(await setItem(home, crypto.randomUUID(), "bought", { opId })).toBe("rejected: gone");
    expect(await setItem(home, await idOf("Reis"), "bought", { opId })).toBe("applied");
  });

  test("is remembered for a week, and not for good", async () => {
    const listId = await start();
    await addItem(home, listId, "Kerzen", { opId });
    await addItem(neighbours, await newList(neighbours, SUNDAY), "Zeitung");
    clock(day(6), "12:00");
    expect(await addItem(home, listId, "Kerzen", { opId })).toBe("duplicate");
    clock(day(8), "12:00");
    await addItem(home, listId, "Salz");
    const left = await db.select().from(shoppingOp);
    // Those of the neighbours are their own business.
    expect(left.map(({ householdId }) => householdId).toSorted()).toEqual([home.householdId, neighbours.householdId].toSorted());
  });

  test("of another household says nothing about it", async () => {
    const [ours, theirs] = [await start(), await newList(neighbours, SUNDAY)];
    const ids = { opId, itemId: crypto.randomUUID() };
    expect(await addItem(home, ours, "Kerzen", ids)).toBe("applied");
    expect(await addItem(neighbours, theirs, "Zeitung", ids)).toBe("applied");
    expect([await readList(home), await readList(neighbours)]).toEqual([["Kerzen"], ["Zeitung"]]);
    await setItem(neighbours, ids.itemId, "bought");
    expect(await readList(home)).toEqual(["Kerzen"]);
  });
});

describe("a manual item", () => {
  test("is plain text in one line, and not endless", async () => {
    const listId = await start();
    await addItem(home, listId, "  Kerzen \n <b>rot</b> ");
    expect((await shown(home)).items).toMatchObject([
      { text: "Kerzen <b>rot</b>", origin: "manual", state: "needed", section: "sonstiges", grams: null, foodId: null, mealIds: [], portions: [] },
    ]);
    for (const text of ["", " \n ", "x".repeat(201)]) await expect(addItem(home, listId, text)).rejects.toThrow(ZodError);
    expect(await addItem(home, listId, "x".repeat(200))).toBe("applied");
  });

  test("comes only once with its ID, also with another request", async () => {
    const listId = await start();
    const itemId = crypto.randomUUID();
    for (const text of ["Kerzen", "Salz"]) await addItem(home, listId, text, { itemId });
    expect(await readList(home)).toEqual(["Kerzen"]);
  });

  test("can be removed, ticked or not, and stays away", async () => {
    const listId = await start();
    const [itemId, opId] = [crypto.randomUUID(), crypto.randomUUID()];
    await addItem(home, listId, "Kerzen", { itemId, opId });
    await addItem(home, listId, "Zeitung");
    expect(await removeItem(home, itemId)).toBe("applied");
    expect(await readList(home)).toEqual(["Zeitung"]);
    // The answer to the first request was lost, and it comes again.
    expect(await addItem(home, listId, "Kerzen", { itemId, opId })).toBe("duplicate");
    expect(await setItem(home, itemId, "bought")).toBe("rejected: gone");
    await tick("Zeitung");
    expect(await removeItem(home, await idOf("Zeitung", "bought"))).toBe("applied");
    expect(await readList(home)).toEqual([]);
  });

  test("that is gone already is no reason to complain, and a repeated request does nothing", async () => {
    const listId = await start();
    await addItem(home, listId, "Kerzen");
    const [itemId, opId] = [await idOf("Kerzen"), crypto.randomUUID()];
    expect(await removeItem(home, itemId, opId)).toBe("applied");
    expect(await removeItem(home, itemId, opId)).toBe("duplicate");
    expect(await removeItem(home, itemId)).toBe("applied");
  });

  test("is the only thing that can be removed", async () => {
    await cook([grams(500, rice), line("Salz")]);
    const listId = await start();
    await tick("Reis");
    const before = await itemsOn(listId);
    for (const { id } of before) expect(await removeItem(home, id)).toBe("rejected: from_plan");
    expect([await itemsOn(listId), await gramsOf(home, rice)]).toEqual([before, 500]);
  });

  test("finds no room on a full list", async () => {
    await cook([line("Salz"), line("Pfeffer")]);
    const listId = await start();
    const row = { householdId: home.householdId, listId, text: "x", section: "sonstiges", state: "bought", settledAt: new Date(), origin: "manual", mealIds: [] } as const;
    await db.insert(shoppingItem).values(Array(199).fill(row));
    expect(await addItem(home, listId, "Der letzte")).toBe("applied");
    await expect(addItem(home, listId, "Einer zu viel")).rejects.toThrow(ListFullError);
    await start(day(8));
    expect(await addItem(home, listId, "Wieder Platz")).toBe("applied");
  });
});

describe("a new list", () => {
  test("starts after the old one, or today if that is over or the end is before", async () => {
    await start(day(1));
    clock(day(5), "08:00");
    await start(day(7));
    expect(await shown(home)).toMatchObject({ startDate: day(5), endDate: day(7) });
    await start(day(14));
    expect(await shown(home)).toMatchObject({ startDate: day(8), endDate: day(14) });
    await start(day(10));
    expect(await shown(home)).toMatchObject({ startDate: day(5), endDate: day(10) });
    expect(await db.select().from(shoppingList)).toHaveLength(4);
  });

  test.each([true, false])("takes open manual items along if that is wanted (%s), and calculates the others anew", async (carryOver) => {
    await eat(rice, 500);
    const old = await start();
    for (const text of ["Kerzen", "Zeitung"]) await addItem(home, old, text);
    await tick("Zeitung");
    await start(day(8), carryOver);
    expect(await readList(home)).toEqual(carryOver ? ["Reis 500", "Kerzen"] : ["Reis 500"]);
    const left = (await itemsOn(old)).map(({ text, state }) => [text, state]);
    expect(left).toEqual([...(carryOver ? [] : [["Kerzen", "needed"]]), ["Reis", "needed"], ["Zeitung", "bought"]]);

    expect(await addItem(home, old, "Brot")).toBe("applied");
    expect(await readList(home)).toContain("Brot");
  });

  test("does not list again what the old one settled, until that is unticked", async () => {
    await cook([grams(500, rice), line("Salz")]);
    const old = await start();
    for (const text of ["Reis", "Salz"]) await tick(text);
    await start(day(8));
    expect(await readList(home)).toEqual([]);
    for (const { id } of await itemsOn(old)) await setItem(home, id, "needed");
    expect(await readList(home)).toEqual(["Reis 500", "Salz"]);
  });
});

describe("correcting the amount of what is ticked", () => {
  /** What is on the list, whoever has ticked it and when. */
  const rowOf = async (id: string) => (await db.select().from(shoppingItem).where(eq(shoppingItem.id, id)))[0]!;
  const booked = async () => (await ledgerOf(home)).filter(({ voidedAt, reason }) => !voidedAt && reason !== "cooked").map(({ grams }) => grams);

  test("replaces the booking, and it is still the purchase of that time", async () => {
    await eat(rice, 500);
    await start();
    const id = await idOf("Reis");
    await setItem(home, id, "bought");
    const before = await rowOf(id);
    clock(TODAY, "13:00");
    await check(rice, 400);
    clock(TODAY, "14:00");
    const beat = { ...home, personId: await newPerson(home, "Beat") };
    expect(await setItem(beat, id, "bought", { grams: 800, corrects: 500 })).toBe("applied");
    expect(await rowOf(id)).toEqual({ ...before, grams: 800, tickedGrams: 800, isAssumed: false, isCorrected: true });
    // Somebody has looked since, whatever was bought before that.
    expect(await gramsOf(home, rice)).toBe(400);
    expect(await booked()).toEqual([800, 400]);
    expect((await ledgerOf(home)).filter(({ voidedAt }) => voidedAt)).toMatchObject([{ reason: "bought", grams: 500 }]);
    await expectRight(home);
  });

  test("changes what is still missing, up and down", async () => {
    await eat(rice, 500);
    await start();
    const id = await idOf("Reis");
    await setItem(home, id, "bought", { grams: 300 });
    expect(await setItem(home, id, "bought", { grams: 100, corrects: 300 })).toBe("applied");
    expect((await riceOnly()).toSorted()).toEqual(["Reis 100 bought", "Reis 400"]);
    expect(await setItem(home, id, "bought", { grams: 900, corrects: 100 })).toBe("applied");
    expect(await riceOnly()).toEqual(["Reis 900 bought"]);
    await setItem(home, id, "needed");
    expect(await gramsOf(home, rice)).toBe(0);
    expect(await riceOnly()).toEqual(["Reis 500"]);
  });

  test.each(["active", "closed"])("keeps the purchase if nothing is missing any more, on the %s list", async (which) => {
    const mealId = await eat(rice, 500);
    await start();
    const id = await idOf("Reis");
    await setItem(home, id, "bought");
    await mark(home, mealId, "skipped");
    if (which === "closed") await start();
    expect(await setItem(home, id, "bought", { grams: 700, corrects: 500 })).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(700);
    expect(await rowOf(id)).toMatchObject({ state: "bought", grams: 700 });
    await expectRight(home);
  });

  test("of 'have it' counts beside what was known then, and what was eaten since", async () => {
    await check(rice, 200);
    const mealId = await eat(rice, 600, TODAY);
    await start();
    const id = await idOf("Reis");
    await setItem(home, id, "have", { grams: 400 });
    clock(TODAY, "13:00");
    await mark(home, mealId, "cooked");
    expect(await gramsOf(home, rice)).toBe(0);
    expect(await setItem(home, id, "have", { grams: 1000, corrects: 400 })).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(600);
    await expectRight(home);
    await setItem(home, id, "needed");
    expect(await booked()).toEqual([200]);
  });

  test("moves what somebody has said to have beside it", async () => {
    await eat(rice, 1000);
    await start();
    const id = await idOf("Reis");
    await setItem(home, id, "bought", { grams: 300 });
    await setItem(home, await idOf("Reis"), "have", { grams: 200 });
    expect(await gramsOf(home, rice)).toBe(500);
    await setItem(home, id, "bought", { grams: 600, corrects: 300 });
    expect(await gramsOf(home, rice)).toBe(800);
    await expectRight(home);
  });

  test("is refused if another amount is booked than the person has seen", async () => {
    await eat(rice, 500);
    await start();
    const id = await idOf("Reis");
    await setItem(home, id, "bought", { grams: 300 });
    const before = [await rowOf(id), await ledgerOf(home)];
    expect(await setItem(home, id, "bought", { grams: 700, corrects: 400 })).toBe("rejected: already_settled");
    expect([await rowOf(id), await ledgerOf(home)]).toEqual(before);
    // Whoever says what is booked anyway has got what they want.
    expect(await setItem(home, id, "bought", { grams: 300, corrects: 400 })).toBe("applied");
    expect([await rowOf(id), await ledgerOf(home)]).toEqual(before);
  });

  test("is no longer the amount of whoever has ticked it", async () => {
    await eat(rice, 500);
    await start();
    const id = await idOf("Reis");
    const shownItem = async () => (await getActiveList(home))!.items.find((item) => item.id === id)!;
    const others = { ...home, personId: await newPerson(home, "Beat") };
    await setItem(others, id, "bought", { grams: 500 });
    expect(await shownItem()).toMatchObject({ grams: 500, settled: { by: "Beat" }, isCorrected: false });
    await setItem(home, id, "bought", { grams: 700, corrects: 500 });
    expect(await shownItem()).toMatchObject({ grams: 700, settled: { by: "Beat" }, isCorrected: true });
    // A late tick, which would name Beat for an amount that is not from Beat.
    expect(await setItem(home, id, "bought", { grams: 300 })).toBe("rejected: already_settled");
    await setItem(home, id, "needed");
    await setItem(home, id, "have", { grams: 500 });
    expect(await shownItem()).toMatchObject({ isCorrected: false });
    await setItem(others, id, "have", { grams: 600, corrects: 500 });
    expect(await shownItem()).toMatchObject({ grams: 600, isCorrected: true });
  });

  test("means nothing for an item that is open", async () => {
    await eat(rice, 500);
    await start();
    const before = await itemsOn((await shown(home)).id);
    expect(await setItem(home, before[0]!.id, "needed", { grams: 5 })).toBe("applied");
    expect(await itemsOn((await shown(home)).id)).toEqual(before);
  });

  test("ticks it again if somebody else has taken it back meanwhile", async () => {
    await eat(rice, 500);
    await start();
    const id = await idOf("Reis");
    await setItem(home, id, "bought");
    await setItem(home, id, "needed");
    expect(await setItem(home, id, "bought", { grams: 700, corrects: 500 })).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(700);
  });

  test("with an amount that cannot be is rejected, and changes nothing", async () => {
    await check(rice, 200);
    await eat(rice, 700);
    await start();
    const id = await idOf("Reis");
    for (const state of ["bought", "have"] as const) {
      await setItem(home, id, state, { grams: 500 });
      const before = [await rowOf(id), await ledgerOf(home)];
      const wrong = [0, -5, 10_000_001, NaN, ...(state === "have" ? [9_999_900] : [])];
      for (const grams of wrong) expect(await setItem(home, id, state, { grams, corrects: 500 }), `${state} ${grams}`).toBe("rejected: grams");
      expect([await rowOf(id), await ledgerOf(home)]).toEqual(before);
    }
  });

  test("is refused once the food is only there or not", async () => {
    await eat(rice, 500);
    await start();
    const id = await idOf("Reis");
    await setItem(home, id, "bought");
    await setTracking(home, rice, "simple");
    const before = await ledgerOf(home);
    expect(await setItem(home, id, "bought", { grams: 700, corrects: 500 })).toBe("rejected: grams");
    expect(await ledgerOf(home)).toEqual(before);
    // Tracked by amount again, it only corrects what was, and not what is there now.
    await setTracking(home, rice, "amount");
    const now = await stock(rice);
    expect(await setItem(home, id, "bought", { grams: 700, corrects: 500 })).toBe("applied");
    expect(await rowOf(id)).toMatchObject({ grams: 700, tickedGrams: null });
    expect(await stock(rice)).toEqual(now);
  });
});

describe("an amount that nobody sends", () => {
  beforeEach(async () => {
    await savePortion(home, rice, "stueck", 130);
    await eat(rice, 300);
    await start();
  });

  test("is the one on the list, in whole pieces, and nobody has said it", async () => {
    const id = await idOf("Reis");
    expect(await setItem(home, id, "bought", { grams: null, isAssumed: false })).toBe("applied");
    expect((await db.select().from(shoppingItem).where(eq(shoppingItem.id, id)))[0]).toMatchObject({ grams: 390, tickedGrams: 390, isAssumed: true });
  });

  test("is the booked one of an item that is settled in another way", async () => {
    const id = await idOf("Reis");
    await setItem(home, id, "bought", { grams: 100 });
    expect(await setItem(home, id, "have", { grams: null })).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(100);
  });
});

describe("a phone that still shows a closed list", () => {
  /** Rice, salt and candles, all open, on a list that is closed by a new one. */
  async function closed(carryOver = true) {
    const meal = await cook([grams(500, rice), line("Salz")]);
    const old = await start();
    await addItem(home, old, "Kerzen");
    const ids = new Map((await itemsOn(old)).map(({ text, id }) => [text, id]));
    const close = () => start(day(8), carryOver);
    return { meal, old, close, idOn: (text: string) => ids.get(text)! };
  }

  test("ticks the item for the same food or line on the active one, and only once", async () => {
    const { close, idOn } = await closed();
    await close();
    await eat(rice, 200, day(6));
    expect(await setItem(home, idOn("Reis"), "bought", { grams: 500 })).toBe("applied");
    expect((await riceOnly()).toSorted()).toEqual(["Reis 200", "Reis 500 bought"]);
    await setItem(home, await idOf("Reis"), "bought");
    expect(await setItem(home, idOn("Reis"), "bought", { grams: 500 })).toBe("rejected: not_needed");
    expect(await gramsOf(home, rice)).toBe(700);
    expect(await setItem(home, idOn("Salz"), "have")).toBe("applied");
    expect(await setItem(home, idOn("Salz"), "have")).toBe("rejected: not_needed");
    expect((await readList(home)).toSorted()).toEqual(["Kerzen", "Reis 200 bought", "Reis 500 bought", "Salz have"]);
    await expectRight(home);
  });

  test("ticks a manual item, also one that was not taken along", async () => {
    for (const carryOver of [true, false]) {
      const { close, idOn } = await closed(carryOver);
      const active = await close();
      if (!carryOver) {
        expect(await setItem(home, idOn("Kerzen"), "bought")).toBe("rejected: not_needed");
        await addItem(home, active, "Kerzen");
      }
      expect(await setItem(home, idOn("Kerzen"), "bought")).toBe("applied");
      expect((await itemsOn(active)).filter(({ text }) => text === "Kerzen")).toMatchObject([{ state: "bought" }]);
      await removeItem(home, await idOf("Kerzen", "bought"));
    }
  });

  test("ticks nothing that nobody needs any more", async () => {
    const { meal, old, close, idOn } = await closed();
    await close();
    await deleteMeal(home, meal, { version: 1, withLeftovers: false });
    const before = [await itemsOn(old), await itemsOn((await shown(home)).id)];
    for (const text of ["Reis", "Salz"]) {
      for (const state of ["bought", "have"] as const) expect(await setItem(home, idOn(text), state), text).toBe("rejected: not_needed");
    }
    expect([await itemsOn(old), await itemsOn((await shown(home)).id)]).toEqual(before);
    expect(await ledgerOf(home)).toEqual([]);
  });

  test("never books twice what somebody has bought since, from whichever list", async () => {
    const { close, idOn } = await closed();
    await close();
    await eat(rice, 300, day(6));
    const twice = async () => {
      const before = await ledgerOf(home);
      for (const state of ["bought", "have"] as const) {
        expect(await setItem(home, idOn("Reis"), state, { grams: 300 })).toBe("rejected: not_needed");
      }
      expect(await ledgerOf(home)).toEqual(before);
    };
    // Twice on the old list, and the rest stays open.
    expect(await setItem(home, idOn("Reis"), "bought", { grams: 300 })).toBe("applied");
    await twice();
    expect((await riceOnly()).toSorted()).toEqual(["Reis 300 bought", "Reis 500"]);
    // Taken back, it can be bought again, now on the active one.
    await setItem(home, await idOf("Reis", "bought"), "needed");
    expect(await setItem(home, idOn("Reis"), "have", { grams: 300 })).toBe("applied");
    await setItem(home, await idOf("Reis", "have"), "needed");
    await setItem(home, await idOf("Reis"), "bought", { grams: 300 });
    await twice();
    // Also when that list is closed by now.
    clock(TODAY, "12:05");
    await start(day(9));
    expect(await riceOnly()).toEqual(["Reis 500"]);
    await twice();
    await expectRight(home);
  });

  test("counts nothing that was bought before with the list itself", async () => {
    await cook([grams(500, rice)]);
    await start();
    await tick("Reis");
    await eat(rice, 200, day(2));
    const extra = await idOf("Reis");
    await start(day(8));
    expect(await setItem(home, extra, "bought")).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(700);
  });

  test("finds what was bought for other meals as well", async () => {
    const { close, idOn } = await closed();
    await close();
    const second = await cook([grams(200, rice)], day(2));
    await setItem(home, await idOf("Reis"), "bought", { grams: 100 });
    // What is open is for the same meal as on the old list again, and what was bought was for both.
    await deleteMeal(home, second, { version: 1, withLeftovers: false });
    expect((await riceOnly()).toSorted()).toEqual(["Reis 100 bought", "Reis 400"]);
    expect(await setItem(home, idOn("Reis"), "bought", { grams: 100 })).toBe("rejected: not_needed");
    expect(await gramsOf(home, rice)).toBe(100);
  });

  test("ticks on the active list, not on another closed one, whatever others have bought", async () => {
    const texts = ["Salz", "Pfeffer", "Zimt", "Nelken", "Lorbeer", "Thymian"];
    await cook(texts.map((text) => line(text)));
    const old = await start();
    await addItem(home, old, "Kerzen");
    const first = await itemsOn(old);
    const second = await start(day(8), false);
    clock(TODAY, "12:05");
    const active = await start(day(9));
    await addItem(home, active, "Kerzen");
    const theirs = await newList(neighbours, SUNDAY);
    await addItem(neighbours, theirs, "Kerzen");
    await setItem(neighbours, (await itemsOn(theirs))[0]!.id, "bought");
    for (const { id, text } of first) expect(await setItem(home, id, "bought"), text).toBe("applied");
    expect((await itemsOn(active)).map(({ state }) => state)).toEqual(first.map(() => "bought"));
    expect((await itemsOn(second)).map(({ state }) => state)).toEqual(texts.map(() => "needed"));
  });

  test("ticks the line of the same meal, or that of another one if it is gone", async () => {
    const lines = [line("Salz")];
    const [first, second] = [await cook(lines, day(1)), await cook(lines, day(2))];
    const old = await start();
    const items = await itemsOn(old);
    const idOfMeal = (mealId: string) => items.find(({ mealIds }) => mealIds[0] === mealId)!.id;
    await start(day(8));
    const settled = async () => (await shown(home)).items.filter(({ state }) => state === "bought").map(({ mealIds }) => mealIds[0]);
    await setItem(home, idOfMeal(second), "bought");
    expect(await settled()).toEqual([second]);
    expect(await setItem(home, idOfMeal(second), "bought")).toBe("rejected: not_needed");
    expect(await settled()).toEqual([second]);
    // Nobody has bought this one, although the text is the same.
    expect(await setItem(home, idOfMeal(first), "bought")).toBe("applied");
    expect((await settled()).toSorted()).toEqual([first, second].toSorted());

    const third = await cook(lines, day(3));
    await start(day(9));
    const [old3] = (await shown(home)).items;
    await start(day(10));
    await deleteMeal(home, third, { version: 1, withLeftovers: false });
    for (const date of [day(4), day(5)]) await cook(lines, date);
    expect(await setItem(home, old3!.id, "bought")).toBe("applied");
    expect(await setItem(home, old3!.id, "bought")).toBe("rejected: not_needed");
    expect(await settled()).toHaveLength(1);
    expect((await shown(home)).items).toHaveLength(2);
  });

  test("ticks what is of the same kind first, and no food for a text", async () => {
    const meal = await cook([line("Salz")], day(1));
    const old = await start();
    for (const text of ["Salz", "Reis"]) await addItem(home, old, text);
    const items = await itemsOn(old);
    const idFor = (text: string, origin: string) => items.find((item) => item.text === text && item.origin === origin)!.id;
    const [planned, manual, manualRice] = [idFor("Salz", "plan"), idFor("Salz", "manual"), idFor("Reis", "manual")];
    const active = await start(day(8), false);
    // So many that the order of the IDs cannot be right by chance.
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) await addItem(home, active, "Salz");
      await cook([line("Salz")], day(2 + i));
    }
    const settled = async () => (await itemsOn(active)).filter(({ state }) => state === "bought").map(({ origin }) => origin).toSorted();
    await deleteMeal(home, meal, { version: 1, withLeftovers: false });
    await setItem(home, planned, "bought");
    expect(await settled()).toEqual(["plan"]);
    await setItem(home, manual, "bought");
    expect(await settled()).toEqual(["manual", "plan"]);
    await eat(rice, 500);
    expect(await setItem(home, manualRice, "bought")).toBe("rejected: not_needed");
    expect(await ledgerOf(home)).toEqual([]);
  });

  test("says yes to the same tick again, whatever amount comes with an item that has none", async () => {
    await closed();
    const id = await idOf("Salz");
    for (const amount of [null, 5, null]) expect(await setItem(home, id, "bought", { grams: amount })).toBe("applied");
    expect(await readList(home)).toContain("Salz bought");
  });

  test("cannot untick there what is open there, as the tick is on the active one", async () => {
    const { close, idOn } = await closed();
    await close();
    await setItem(home, idOn("Reis"), "bought");
    expect(await setItem(home, idOn("Reis"), "needed")).toBe("rejected: list_closed");
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test("has nothing to take back there unless this person has ticked it on the active one", async () => {
    const { old, close, idOn } = await closed();
    await close();
    const beat = { ...home, personId: await newPerson(home, "Beat") };
    const before = await itemsOn(old);
    for (const text of ["Reis", "Salz", "Kerzen"]) expect(await setItem(home, idOn(text), "needed"), text).toBe("applied");
    await setItem(beat, await idOf("Reis"), "bought");
    expect(await setItem(home, idOn("Reis"), "needed")).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(500);
    expect(await itemsOn(old)).toEqual(before);
    await setItem(home, idOn("Salz"), "have");
    expect(await setItem(home, idOn("Salz"), "needed")).toBe("rejected: list_closed");
  });

  test("takes back a row only if none of its lines is still ticked on the active one", async () => {
    for (const date of [day(1), day(2)]) await cook([line("Salz")], date);
    const lines = (await itemsOn(await start())).map(({ id }) => id);
    await start(day(8));
    await setItem(home, lines[1]!, "bought");
    expect(await setItem(home, lines, "needed")).toBe("rejected: list_closed");
  });

  test("corrects on the active one what it has ticked there", async () => {
    const { close, idOn } = await closed();
    await close();
    await setItem(home, idOn("Reis"), "bought", { grams: 750 });
    expect(await setItem(home, idOn("Reis"), "bought", { grams: 300, corrects: 750 })).toBe("applied");
    expect(await setItem(home, idOn("Reis"), "bought", { grams: 200, corrects: 300 })).toBe("applied");
    expect(await gramsOf(home, rice)).toBe(200);
    expect((await riceOnly()).toSorted()).toEqual(["Reis 200 bought", "Reis 300"]);
    // Once more, by a request that nobody knows: the amount is right already.
    const before = await ledgerOf(home);
    expect(await setItem(home, idOn("Reis"), "bought", { grams: 200, corrects: 300 })).toBe("applied");
    expect(await ledgerOf(home)).toEqual(before);
    // Somebody has corrected it since.
    await setItem(home, await idOf("Reis", "bought"), "bought", { grams: 250, corrects: 200 });
    expect(await setItem(home, idOn("Reis"), "bought", { grams: 100, corrects: 200 })).toBe("rejected: already_settled");
    expect(await gramsOf(home, rice)).toBe(250);
    await expectRight(home);
  });

  test("does not correct what others have bought", async () => {
    const { close, idOn } = await closed();
    await close();
    const beat = { ...home, personId: await newPerson(home, "Beat") };
    await setItem(beat, await idOf("Reis"), "bought", { grams: 750 });
    expect(await setItem(home, idOn("Reis"), "bought", { grams: 300, corrects: 750 })).toBe("rejected: not_needed");
    expect(await gramsOf(home, rice)).toBe(750);
  });

  test("unticks a manual item, which then is on the active one", async () => {
    const { old, close, idOn } = await closed();
    await tick("Kerzen");
    const active = await close();
    expect(await readList(home)).toEqual(["Reis 500", "Salz"]);
    await setItem(home, idOn("Kerzen"), "have");
    expect((await itemsOn(old)).map(({ text }) => text)).toContain("Kerzen");
    expect(await setItem(home, idOn("Kerzen"), "needed")).toBe("applied");
    expect(await readList(home)).toEqual(["Reis 500", "Kerzen", "Salz"]);
    expect((await itemsOn(old)).map(({ text }) => text)).not.toContain("Kerzen");
    expect((await itemsOn(active)).find(({ text }) => text === "Kerzen")).toMatchObject({ id: idOn("Kerzen"), origin: "manual", state: "needed" });
    // Another phone does the same.
    expect(await setItem(home, idOn("Kerzen"), "needed")).toBe("applied");
  });

  test("unticks nothing onto a full list", async () => {
    const { close, idOn } = await closed();
    await tick("Kerzen");
    const listId = await close();
    const row = { householdId: home.householdId, listId, text: "x", section: "sonstiges", state: "needed", origin: "manual", mealIds: [] } as const;
    await db.insert(shoppingItem).values(Array(200).fill(row));
    await expect(setItem(home, idOn("Kerzen"), "needed")).rejects.toThrow(ListFullError);
  });

  test("changes what was settled there where it is", async () => {
    const { old, close, idOn } = await closed();
    await tick("Reis");
    await close();
    await setItem(home, idOn("Reis"), "have", { grams: 600 });
    expect(await gramsOf(home, rice)).toBe(600);
    expect(read(await itemsOn(old))).toContain("Reis 600 have");
    await setItem(home, idOn("Reis"), "needed");
    expect(await gramsOf(home, rice)).toBe(0);
    expect(await riceOnly()).toEqual(["Reis 500"]);
  });
});

describe("a list that was started a moment ago", () => {
  test("stays when somebody starts it again, who still sees the one before", async () => {
    const replace = (replaces: string | null, endDate: string) => createList(home, { endDate, carryOver: true, replaces });
    const first = await replace(null, SUNDAY);
    await addItem(home, first, "Kerzen");
    expect(await replace(null, day(6))).toBe(first);
    const second = await replace(first, day(8));
    expect(second).not.toBe(first);
    // Also much later, for example from a page that was left open.
    clock(day(2), "12:00");
    for (const old of [first, null]) expect(await replace(old, day(9))).toBe(second);
    expect(await shown(home)).toMatchObject({ id: second, endDate: day(8), items: [{ text: "Kerzen" }] });
  });

  test("cannot be replaced by way of another household, and only by a list there is", async () => {
    const theirs = await newList(neighbours, SUNDAY);
    const wrong = { endDate: SUNDAY, carryOver: true };
    for (const replaces of [theirs, crypto.randomUUID()]) {
      await expect(createList(home, { ...wrong, replaces })).rejects.toThrow(NotFoundError);
    }
    expect(await activeList(home)).toBeUndefined();
    expect(await activeList(neighbours)).toMatchObject({ id: theirs });
    const ours = await start();
    expect(await createList(home, { ...wrong, replaces: theirs })).toBe(ours);
    await expect(createList(home, { ...wrong, replaces: "x" })).rejects.toThrow(ZodError);
  });
});

describe("closed lists", () => {
  test("keep what was booked, and show what was never bought in whole pieces of now", async () => {
    await savePortion(home, rice, "stueck", 100);
    await savePortion(home, chicken, "stueck", 100);
    await cook([grams(380, rice), grams(380, chicken)]);
    await start();
    await tick("Poulet");
    const { id } = await shown(home);
    await start();
    expect(read((await getList(home, id)).items)).toEqual(["Poulet 400 bought", "Reis 400"]);
    for (const foodId of [rice, chicken]) await savePortion(home, foodId, "stueck", 150);
    expect(read((await getList(home, id)).items)).toEqual(["Poulet 400 bought", "Reis 450"]);
  });

  test("can be looked at, the last one first, with what was bought", async () => {
    await cook([grams(500, rice), line("Salz")], day(1), "Risotto");
    const first = await start(day(3));
    await addItem(home, first, "Kerzen");
    for (const text of ["Reis", "Kerzen"]) await tick(text);
    expect(await getClosedLists(home)).toEqual([]);
    clock(day(1), "12:00");
    const second = await start(day(5));
    clock(day(2), "12:00");
    await addItem(home, second, "Zeitung");
    await tick("Zeitung");
    await start(day(8));
    expect(await getClosedLists(home)).toEqual([
      { id: second, startDate: day(4), endDate: day(5), counts: { needed: 0, have: 0, bought: 1 } },
      { id: first, startDate: TODAY, endDate: day(3), counts: { needed: 1, have: 0, bought: 2 } },
    ]);

    const list = await getList(home, first);
    expect(list).toMatchObject({ id: first, startDate: TODAY, endDate: day(3), isClosed: true });
    expect(read(list.items)).toEqual(["Reis 500 bought", "Kerzen bought", "Salz"]);
    expect(list.meals).toMatchObject([{ title: "Risotto", date: day(1) }]);
    expect(await shown(home)).toMatchObject({ isClosed: false });
  });

  test("without anything on them are left out, and only the last ten are shown", async () => {
    const used: string[] = [];
    for (let i = 0; i < 12; i++) {
      clock(TODAY, `12:${10 + i}`);
      used.unshift(await start());
      await addItem(home, used[0]!, "Kerzen");
      await tick("Kerzen");
      await start();
    }
    expect((await getClosedLists(home)).map(({ id }) => id)).toEqual(used.slice(0, 10));
  });

  test("still take a tick back, as somebody may have noticed a mistake too late", async () => {
    await eat(rice, 500, day(6));
    const old = await start(day(7));
    await tick("Reis");
    await start(day(8));
    const [item] = (await getList(home, old)).items;
    await setItem(home, item!.id, "needed");
    expect(read((await getList(home, old)).items)).toEqual(["Reis 500"]);
    expect(await readList(home)).toEqual(["Reis 500"]);
  });

  test("of another household are not there", async () => {
    const theirs = await newList(neighbours, SUNDAY);
    await addItem(neighbours, theirs, "Zeitung");
    await newList(neighbours, SUNDAY, false);
    expect(await getClosedLists(neighbours)).toHaveLength(1);
    expect(await getClosedLists(home)).toEqual([]);
    for (const id of [theirs, crypto.randomUUID()]) await expect(getList(home, id)).rejects.toThrow(NotFoundError);
  });
});

describe("the last day", () => {
  test("can move, and the items follow", async () => {
    await eat(rice, 500, day(2));
    await eat(rice, 300, SUNDAY);
    const listId = await start(day(2));
    await addItem(home, listId, "Kerzen");
    await tick("Reis");
    await changeRange(home, { endDate: SUNDAY });
    expect((await readList(home)).toSorted()).toEqual(["Kerzen", "Reis 300", "Reis 500 bought"]);
    expect(await shown(home)).toMatchObject({ id: listId, startDate: TODAY, endDate: SUNDAY });
    await changeRange(home, { endDate: day(1) });
    expect(await readList(home)).toEqual(["Reis 500 bought", "Kerzen"]);
  });

  test("is a real day, from today on and not months ahead", async () => {
    await start(day(56));
    for (const endDate of [day(-1), day(57), "2027-02-30", "morgen", ""]) {
      await expect(start(endDate), endDate).rejects.toThrow(ZodError);
      await expect(changeRange(home, { endDate }), endDate).rejects.toMatchObject({ issues: [{ path: ["endDate"] }] });
    }
    await changeRange(home, { endDate: TODAY });
    await start(day(3));
    expect(await shown(home)).toMatchObject({ startDate: day(1) });
    await expect(changeRange(home, { endDate: TODAY })).rejects.toThrow(ZodError);
    await changeRange(home, { endDate: day(1) });
    await expect(changeRange(neighbours, { endDate: SUNDAY })).rejects.toThrow(NotFoundError);
  });

  test("moves further up to where a new list would have gone, as the quick check belongs to every weekly shop", async () => {
    await start(day(1));
    expect(await shown(home)).toMatchObject({ endDate: day(1), latestEnd: SUNDAY });
    await expect(changeRange(home, { endDate: day(5) })).rejects.toThrow(NewListNeededError);
    expect(await shown(home)).toMatchObject({ endDate: day(1) });
    await changeRange(home, { endDate: SUNDAY });
    // Whoever has chosen a later day at the start keeps it, and can go back, but not further again.
    await start(day(9));
    expect(await shown(home)).toMatchObject({ latestEnd: day(9) });
    await expect(changeRange(home, { endDate: day(10) })).rejects.toThrow(NewListNeededError);
    await changeRange(home, { endDate: day(9) });
    await changeRange(home, { endDate: day(6) });
    await expect(changeRange(home, { endDate: day(7) })).rejects.toThrow(NewListNeededError);
  });

  test("of a list from Saturday moves to the end of the next week, but not on Friday through another week", async () => {
    clock(day(3), "09:00");
    await start(day(7));
    clock(day(7), "17:30");
    await changeRange(home, { endDate: day(11) });
    clock(day(9), "19:00");
    expect(await shown(home)).toMatchObject({ endDate: day(11), latestEnd: day(11) });
    await expect(changeRange(home, { endDate: day(18) })).rejects.toThrow(NewListNeededError);
    await start(day(18));
    expect(await shown(home)).toMatchObject({ endDate: day(18), latestEnd: day(18) });
  });

  test("does not move further once the list is a week old, whenever its days began", async () => {
    clock(day(3), "09:00");
    await start(day(5));
    clock(day(9), "23:00");
    expect(await shown(home)).toMatchObject({ latestEnd: day(11) });
    await changeRange(home, { endDate: day(10) });
    clock(day(10), "00:01");
    expect(await shown(home)).toMatchObject({ latestEnd: day(10) });
    await expect(changeRange(home, { endDate: day(11) })).rejects.toThrow(NewListNeededError);
    // The same day again, as from a request that comes twice.
    await changeRange(home, { endDate: day(10) });
    // On Saturday for the days from the next week on, so those on the list begin later.
    await start(day(19));
    expect(await shown(home)).toMatchObject({ startDate: day(11), latestEnd: day(19) });
  });

  test("of an old list takes nothing with it that is still open", async () => {
    await updateFoodPrefs(home, milk, { regular: true });
    await say(milk, "out");
    await cook([grams(300, rice), line("1 Bund Schnittlauch")], day(8));
    const old = await start(day(8));
    await addItem(home, old, "Kerzen");
    await cook([grams(200, chicken)], day(9));
    clock(day(7), "08:00");
    const open = await readList(home);
    expect(open).toEqual(["Milch", "Reis 300", "1 Bund Schnittlauch", "Kerzen"]);
    await start(day(11));
    expect((await readList(home)).toSorted()).toEqual([...open, "Poulet 200"].toSorted());
  });
});

describe("lines with the same text", () => {
  const parsley = [line("etwas Petersilie")];
  const rowsOf = async () => {
    const rows = Map.groupBy((await shown(home)).items, ({ row }) => row);
    return [...rows.values()].map((items) => `${items.length} ${items[0]!.text} ${items[0]!.state}`).toSorted();
  };
  const parsleyIds = async (state = "needed") =>
    (await shown(home)).items.filter((item) => item.text === "etwas Petersilie" && item.origin === "plan" && item.state === state).map(({ id }) => id);

  test("are one row, and are ticked together, once per request", async () => {
    for (const date of [day(1), day(2), day(3)]) await cook([...parsley, grams(5, milk)], date);
    await cook([line("etwas Petersilie"), line("etwas Petersilie", { foodId: rice })], SUNDAY);
    const listId = await start();
    // Somebody has written this, and may mean something else.
    for (let i = 0; i < 2; i++) await addItem(home, listId, "etwas Petersilie");
    expect(await rowsOf()).toEqual(["1 Milch needed", "1 etwas Petersilie needed", "1 etwas Petersilie needed", "1 etwas Petersilie needed", "4 etwas Petersilie needed"]);
    const sections = (await shown(home)).items.filter(({ mealIds, text }) => mealIds.length > 0 && text !== "Milch").map(({ section }) => section);
    expect(sections.toSorted()).toEqual(["sonstiges", "sonstiges", "sonstiges", "sonstiges", "vorrat"]);

    const [ids, opId] = [await parsleyIds(), crypto.randomUUID()];
    expect(await setItem(home, ids, "bought", { opId })).toBe("applied");
    expect(await setItem(home, ids, "bought", { opId })).toBe("duplicate");
    expect((await rowsOf()).filter((text) => text.endsWith("bought"))).toHaveLength(2);
    await cook(parsley, day(2));
    expect(await rowsOf()).toContain("4 etwas Petersilie bought");
    expect(await parsleyIds()).toHaveLength(1);
    // Ticked by themselves later, so it can also be unticked by itself.
    clock(TODAY, "12:05");
    await setItem(home, await parsleyIds(), "bought");
    expect((await rowsOf()).filter((text) => text.endsWith("bought"))).toEqual(["1 etwas Petersilie bought", "1 etwas Petersilie bought", "4 etwas Petersilie bought"]);
    await setItem(home, await parsleyIds("bought"), "needed");
    expect(await parsleyIds()).toHaveLength(6);
    expect(await ledgerOf(home)).toEqual([]);
  });

  test("are ticked as far as they are still there", async () => {
    const meals = [await cook(parsley, day(1)), await cook(parsley, day(2))];
    await start();
    const ids = await parsleyIds();
    await deleteMeal(home, meals[0]!, { version: 1, withLeftovers: false });
    expect(await setItem(home, ids, "bought")).toBe("applied");
    expect(await readList(home)).toEqual(["etwas Petersilie bought"]);
    await deleteMeal(home, meals[1]!, { version: 1, withLeftovers: false });
    expect(await setItem(home, [crypto.randomUUID(), crypto.randomUUID()], "bought")).toBe("rejected: gone");
  });

  test("of a closed list each tick another one, also if their meals are gone", async () => {
    const meals = [await cook(parsley, day(1)), await cook(parsley, day(2))];
    await start();
    const ids = await parsleyIds();
    await start(day(8));
    for (const meal of meals) await deleteMeal(home, meal, { version: 1, withLeftovers: false });
    for (const date of [day(3), day(4)]) await cook(parsley, date);
    expect(await setItem(home, ids, "bought")).toBe("applied");
    expect(await readList(home)).toEqual(["etwas Petersilie bought", "etwas Petersilie bought"]);
    expect(await setItem(home, ids, "bought")).toBe("rejected: not_needed");
  });

  test("of a closed list each tick another one of the active list", async () => {
    const meals = [await cook(parsley, day(1)), await cook(parsley, day(2)), await cook(parsley, day(3))];
    await start();
    const ids = await parsleyIds();
    await start(day(8));
    await deleteMeal(home, meals[1]!, { version: 1, withLeftovers: false });
    expect(await setItem(home, ids, "bought")).toBe("applied");
    expect(await readList(home)).toEqual(["etwas Petersilie bought", "etwas Petersilie bought"]);
    expect(await setItem(home, ids, "bought")).toBe("rejected: not_needed");
    await expectRight(home);
  });
});

describe("the end of a list", () => {
  const end = async () => {
    const { hasEnded, uncovered } = await shown(home);
    return [hasEnded, uncovered[0]?.date ?? null];
  };

  test("is the end of its last day, and says from when on meals are on no list", async () => {
    await eat(rice, 500, day(1));
    await start(day(1));
    expect(await end()).toEqual([false, null]);
    await eat(rice, 500, day(6));
    await eat(rice, 500, day(4));
    expect(await end()).toEqual([false, day(4)]);
    clock(day(1), "23:59");
    expect(await end()).toEqual([false, day(4)]);
    clock(day(2), "00:01");
    expect(await end()).toEqual([true, day(4)]);
    expect(await readList(home)).toEqual([]);
    await changeRange(home, { endDate: SUNDAY });
    expect(await end()).toEqual([false, day(6)]);
    await start(day(8));
    expect(await end()).toEqual([false, null]);
  });

  test("names the meals after it, in the order of time", async () => {
    await cook([grams(500, rice)], day(3), "Risotto");
    await eat(chicken, 200, day(2));
    await start(day(1));
    const uncovered = (await shown(home)).uncovered.map(({ date, slot, title }) => [date, slot, title]);
    expect(uncovered).toEqual([[day(2), "abendessen", "Poulet"], [day(3), "abendessen", "Risotto"]]);
  });

  test("can be chosen by the days on which somebody shops for a meal", async () => {
    expect(await getMealDays(home)).toEqual([]);
    for (const date of [day(3), day(1), TODAY]) await eat(rice, 500, date);
    await eat(chicken, 200, day(3));
    await saveMeal(home, { type: "note", date: day(2), slot: "abendessen", text: "Pizzeria", eaters: [anna] });
    expect(await getMealDays(home)).toEqual([TODAY, day(1), day(3)]);
    clock(TODAY, "21:01");
    expect(await getMealDays(home)).toEqual([day(1), day(3)]);
    expect(await getMealDays(neighbours)).toEqual([]);
  });

  test("counts no meal for which nobody shops, and none that is over", async () => {
    await start(TODAY);
    clock(day(1), "12:00");
    const dishes = [await cook([grams(500, rice)], day(2)), await cook([grams(500, rice)], day(3))];
    expect(await end()).toEqual([true, day(2)]);
    for (const [i, status] of (["cooked", "skipped"] as const).entries()) await mark(home, dishes[i]!, status);
    await saveMeal(home, { type: "note", date: day(1), slot: "abendessen", text: "Pizzeria", eaters: [anna] });
    expect(await end()).toEqual([true, null]);
    await eat(rice, 500, day(1));
    expect(await end()).toEqual([true, day(1)]);
    clock(day(1), "21:01");
    expect(await end()).toEqual([true, null]);
  });

  test("of a closed list is no reason to shop, as there is a newer one", async () => {
    const old = await start(day(1));
    await start(day(2));
    await eat(rice, 500, day(4));
    clock(day(3), "12:00");
    expect(await getList(home, old)).toMatchObject({ isClosed: true, hasEnded: true, uncovered: [] });
    expect(await getActiveList(neighbours)).toBeNull();
    await newList(neighbours, day(3));
    expect(await shown(neighbours)).toMatchObject({ uncovered: [] });
  });
});

describe("what an item says beside its amount", () => {
  const itemOf = async (text: string, state = "needed") => (await shown(home)).items.find((item) => item.text === text && item.state === state)!;

  test("is what is at home, and whether anybody can be sure of it", async () => {
    await cook([grams(500, rice), grams(5, milk), line("Salz")]);
    await start();
    await addItem(home, (await shown(home)).id, "Reis");
    const atHome = async () => Object.fromEntries((await shown(home)).items.map(({ text, origin, atHome }) => [`${text} ${origin}`, atHome]));
    const unknown = { grams: 0, state: null, doubtful: true, confirmedAt: null };
    expect(await atHome()).toEqual({ "Reis plan": unknown, "Milch plan": unknown, "Salz plan": null, "Reis manual": null });
    await check(rice, 200);
    await say(milk, "low");
    expect(await atHome()).toMatchObject({
      "Reis plan": { grams: 200, state: null, doubtful: false, confirmedAt: new Date().toISOString() }, "Milch plan": { grams: 0, state: "low", doubtful: false },
    });
  });

  test("tells why something bought comes back after eight days", async () => {
    const onion = await createFood(home, { name: "Zwiebel", section: "gemuese_fruechte", per100g: { kcal: 40, protein: 1, fat: 0, carbs: 9 } });
    await eat(onion, 300, day(9));
    await start(day(10));
    await tick("Zwiebel");
    clock(day(8), "11:59");
    expect(await readList(home)).toEqual(["Zwiebel 300 bought"]);
    clock(day(8), "12:01");
    expect(await itemOf("Zwiebel")).toMatchObject({ grams: 300, atHome: { grams: 300, doubtful: true, confirmedAt: timeInZurich(TODAY, "12:00").toISOString() }, isExtra: true });
    await setItem(home, (await itemOf("Zwiebel")).id, "have");
    expect((await shown(home)).items.map(({ atHome }) => atHome)).toMatchObject([{ grams: 300, doubtful: false }, { grams: 300, doubtful: false }]);
  });

  test("counts what a meal has used that is over, and stays away from the neighbours' stock", async () => {
    await check(rice, 700);
    await eat(rice, 500, TODAY);
    await eat(rice, 900, day(1));
    await start();
    clock(TODAY, "21:01");
    expect(await itemOf("Reis")).toMatchObject({ grams: 700, atHome: { grams: 200 } });
    expect(await ledgerOf(neighbours)).toEqual([]);
  });

  test("tells an extra from the first item, for a food only", async () => {
    await cook([grams(500, rice), line("Salz")]);
    await start();
    for (const text of ["Reis", "Salz"]) await tick(text);
    await cook([grams(200, rice), line("Salz")], day(2));
    const isExtra = (await shown(home)).items.map(({ text, state, isExtra }) => [text, state, isExtra]).toSorted();
    expect(isExtra).toEqual([["Reis", "bought", false], ["Reis", "needed", true], ["Salz", "bought", false], ["Salz", "needed", false]]);
    // On the next list, it is what is missing, like everything else.
    await start(day(8));
    expect(await itemOf("Reis")).toMatchObject({ grams: 200, isExtra: false });
  });

  test("is who has ticked it and when, by name and nothing more", async () => {
    const beat = { ...home, personId: await newPerson(home, "Beat") };
    await cook([grams(500, rice), line("Salz")]);
    const old = await start();
    await addItem(home, old, "Kerzen");
    for (const text of ["Reis", "Salz", "Kerzen"]) await setItem(beat, await idOf(text), "bought");
    const by = async (ctx: MemberCtx) => (await shown(ctx)).items.map(({ settled }) => settled);
    const at = new Date().toISOString();
    expect(await by(home)).toEqual(Array(3).fill({ by: "Beat", at }));
    clock(day(1), "08:00");
    await setItem(home, await idOf("Salz", "bought"), "bought");
    expect(await by(home)).toEqual(Array(3).fill({ by: "Beat", at }));
    await setItem(home, await idOf("Salz", "bought"), "have");
    expect((await itemOf("Salz", "have")).settled).toEqual({ by: "Anna", at: new Date().toISOString() });
    await setItem(home, await idOf("Kerzen", "bought"), "needed");
    expect((await itemOf("Kerzen")).settled).toBeNull();
    await voidChange(home, (await ledgerOf(home)).at(-1)!.id);
    expect((await itemOf("Reis")).settled).toBeNull();
    // Whoever is no longer in the household has no name here either.
    await setItem(beat, await idOf("Reis"), "bought");
    await db.update(person).set({ removedAt: new Date() }).where(eq(person.id, beat.personId));
    expect((await itemOf("Reis", "bought")).settled).toEqual({ by: null, at: new Date().toISOString() });
    await start(day(8));
    expect((await getList(home, old)).items.find(({ text }) => text === "Reis")).toMatchObject({ settled: { by: null }, atHome: null, isExtra: false });
  });

  test("holds no IDs of people", async () => {
    await eat(rice, 500);
    await start();
    await tick("Reis");
    const sent = JSON.stringify(await shown(home));
    for (const secret of [home.userId, home.personId, home.householdId]) expect(sent).not.toContain(secret);
  });
});

describe("time passing", () => {
  test("takes the food of a meal off the list once it is over", async () => {
    await eat(rice, 500, TODAY);
    await start();
    clock(TODAY, "20:59");
    expect(await readList(home)).toEqual(["Reis 500"]);
    clock(TODAY, "21:01");
    expect(await readList(home)).toEqual([]);
    clock(day(1), "00:01");
    expect(await readList(home)).toEqual([]);
  });

  test("brings back a food whose stock nobody has looked at for long", async () => {
    await check(rice, 500);
    await eat(rice, 300, day(20));
    await start(day(21));
    expect(await readList(home)).toEqual([]);
    clock(day(14), "12:00");
    expect(await readList(home)).toEqual(["Reis 300"]);
  });

  test("costs a look at the list, and once a minute a calculation", async () => {
    await eat(rice, 500);
    await start();
    const usual = await countQueries(() => shown(home));
    expect(usual).toBeLessThanOrEqual(13);
    clock(TODAY, "12:02");
    expect(await countQueries(() => shown(home))).toBeGreaterThan(usual);
    expect(await countQueries(() => shown(home))).toBe(usual);
  });

  test("shows the list even if it cannot be calculated", async () => {
    await eat(rice, 500);
    await start();
    clock(TODAY, "12:02");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await db.execute(sql`alter table shopping_list add constraint broken check (false) not valid`);
    try {
      expect(await readList(home)).toEqual(["Reis 500"]);
      const logged = inspect(log.mock.calls, { depth: null });
      expect(logged).toMatch(/not up to date[^]*broken/);
      for (const secret of ["Reis", rice, home.householdId, SUNDAY]) expect(logged).not.toContain(secret);
    } finally {
      await db.execute(sql`alter table shopping_list drop constraint broken`);
      log.mockRestore();
    }
  });
});

test("four phones that ask at once cause one calculation", async () => {
  await eat(rice, 500);
  await start();
  clock(TODAY, "12:02");
  const queries = vi.spyOn(PostgresJsPreparedQuery.prototype, "execute");
  const calculations = () =>
    (queries.mock.contexts as PostgresJsPreparedQuery<never>[]).filter((query) => query.getQuery().sql.startsWith(`update "shopping_list" set "calculated_at"`));
  let phones: Promise<string[]>[] = [];
  try {
    await whileLocked(sql`select 1 from household where id = ${home.householdId} for update`, async (waiting) => {
      phones = [1, 2, 3, 4].map(() => readList(home));
      await waiting(4);
    });
    expect(await Promise.all(phones)).toEqual(Array(4).fill(["Reis 500"]));
    expect(calculations()).toHaveLength(1);
  } finally {
    queries.mockRestore();
  }
});

test("a list that cannot be calculated is left alone for a minute", async () => {
  await eat(rice, 500);
  await start();
  await newList(neighbours, SUNDAY);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const failures = async (ctx: MemberCtx, seconds: number) => {
    log.mockClear();
    vi.setSystemTime(timeInZurich(TODAY, "12:02").getTime() + seconds * 1000);
    await shown(ctx);
    return log.mock.calls.length;
  };
  await db.execute(sql`alter table shopping_list add constraint broken check (false) not valid`);
  try {
    expect(await failures(home, 0)).toBe(1);
    expect(await failures(home, 59)).toBe(0);
    expect(await failures(neighbours, 59)).toBe(1);
    expect(await failures(home, 61)).toBe(1);
  } finally {
    await db.execute(sql`alter table shopping_list drop constraint broken`);
    log.mockRestore();
  }
  clock(TODAY, "12:05");
  await shown(home);
  expect((await activeList(home))!.calculatedAt).toEqual(new Date());
});

test("without a list, a change costs two short queries more", async () => {
  expect(await countQueries(() => changeList(home, async () => {}))).toBe(2);
});

test("calculating again changes nothing", async () => {
  await cook([grams(500, rice), grams(1000 / 3, chicken), grams(20, milk), line("Salz")]);
  const listId = await start();
  await tick("Salz");
  const before = await itemsOn(listId);
  for (let i = 0; i < 2; i++) await changeList(home, async () => {});
  expect(await itemsOn(listId)).toEqual(before);
});

test("nobody reaches the list of another household, and all answers look the same", async () => {
  await eat(rice, 500);
  const listId = await start();
  await addItem(home, listId, "Kerzen");
  await newList(neighbours, SUNDAY);
  const before = await itemsOn(listId);
  for (const id of [before[0]!.id, before[1]!.id, crypto.randomUUID()]) {
    expect(await setItem(neighbours, id, "bought")).toBe("rejected: gone");
  }
  // As if it was gone, which says nothing about it.
  for (const { id } of before) expect(await removeItem(neighbours, id)).toBe("applied");
  for (const id of [listId, crypto.randomUUID()]) expect(await addItem(neighbours, id, "Fremd")).toBe("rejected: gone");
  expect(await itemsOn(listId)).toEqual(before);
  expect(await readList(neighbours)).toEqual([]);
});

test("what is no change is refused", async () => {
  const listId = await start();
  const base = { opId: crypto.randomUUID(), at: new Date().toISOString() };
  const itemId = crypto.randomUUID();
  const wrong = [
    { ...base, kind: "set_state", itemIds: [itemId], state: "eaten", grams: null },
    { ...base, kind: "set_state", itemIds: [itemId], state: "bought", grams: "500" },
    { ...base, kind: "set_state", itemIds: [itemId], state: "bought" },
    { ...base, kind: "set_state", itemIds: [], state: "bought", grams: null },
    { ...base, kind: "set_state", itemIds: Array(501).fill(itemId), state: "bought", grams: null },
    { ...base, kind: "set_state", itemIds: [itemId, listId], state: "bought", grams: 500 },
    { ...base, kind: "set_state", itemIds: ["x"], state: "have", grams: null },
    { ...base, kind: "set_state", itemIds: [itemId], state: "bought", grams: 500, corrects: "300" },
    // Whoever corrects an amount has said it.
    { ...base, kind: "set_state", itemIds: [itemId], state: "bought", grams: 500, corrects: 300, isAssumed: true },
    { ...base, kind: "delete", itemId },
    { ...base, kind: "remove_manual", itemId: "x" },
    { ...base, opId: "1", kind: "set_state", itemIds: [itemId], state: "have", grams: null },
    { ...base, at: "yesterday", kind: "add_manual", itemId, listId, text: "Kerzen" },
    { ...base, kind: "scan", barcode: "7610200337450" },
  ];
  for (const op of wrong) await expect(applyItemOp(home, op as never), JSON.stringify(op)).rejects.toThrow(ZodError);
  await expect(createList(home, { endDate: SUNDAY, carryOver: true } as never)).rejects.toThrow(ZodError);
});

test("the time on the phone changes nothing", async () => {
  await eat(rice, 500);
  await start();
  const itemId = await idOf("Reis");
  await applyItemOp(home, { opId: crypto.randomUUID(), at: "2020-01-01T00:00:00+01:00", kind: "set_state", itemIds: [itemId], state: "bought", grams: 500 });
  expect((await ledgerOf(home))[0]!.at).toEqual(new Date());
});

describe("the database itself refuses", () => {
  const item = (columns: string, values: string) =>
    sql.raw(`insert into shopping_item (household_id, list_id, text, section, ${columns})
      select household_id, id, 'x', 'vorrat', ${values} from shopping_list`);
  const FOOD = "(select id from food where name = 'Reis')";
  test.each([
    ["shopping_item_state", "state, origin, meal_ids, settled_at", "'gone', 'plan', '{}', now()"],
    ["shopping_item_origin", "state, origin, meal_ids", "'needed', 'scan', '{}'"],
    ["shopping_item_origin", "state, origin, meal_ids", "'needed', 'manual', array[gen_random_uuid()]"],
    ["shopping_item_origin", "state, origin, meal_ids, grams, food_id", `'needed', 'manual', '{}', 5, ${FOOD}`],
    ["shopping_item_grams", "state, origin, meal_ids, grams", "'needed', 'plan', '{}', 5"],
    ["shopping_item_grams", "state, origin, meal_ids, grams, food_id", `'needed', 'plan', '{}', 0, ${FOOD}`],
    ["shopping_item_grams", "state, origin, meal_ids, grams, food_id", `'needed', 'plan', '{}', 'NaN', ${FOOD}`],
    ["shopping_item_settled", "state, origin, meal_ids", "'bought', 'plan', '{}'"],
    ["shopping_item_settled", "state, origin, meal_ids, settled_at", "'needed', 'plan', '{}', now()"],
    ["shopping_item_change", "state, origin, meal_ids, stock_change_id", "'needed', 'plan', '{}', (select id from stock_change)"],
    ["shopping_item_ticked", "state, origin, meal_ids, grams, food_id, ticked_grams", `'needed', 'plan', '{}', 5, ${FOOD}, 5`],
    ["shopping_item_ticked", "state, origin, meal_ids, grams, food_id, settled_at, ticked_grams", `'bought', 'plan', '{}', 5, ${FOOD}, now(), 5`],
  ])("%s: %s = %s", async (constraint, columns, values) => {
    await start();
    await check(chicken, 5);
    await expect(db.execute(item(columns, values))).rejects.toMatchObject({ constraint });
  });

  test("two active lists, and a list that ends before it starts", async () => {
    await start();
    const list = { householdId: home.householdId, startDate: TODAY, endDate: SUNDAY };
    await expect(db.insert(shoppingList).values(list)).rejects.toMatchObject({ constraint: "shopping_list_one_active" });
    const reversed = { ...list, endDate: day(-1), closedAt: new Date() };
    await expect(db.insert(shoppingList).values(reversed)).rejects.toMatchObject({ constraint: "shopping_list_dates" });
  });
});

describe("doubt is judged at the first meal that needs the food", () => {
  // Saturday to Saturday: what was bought a week ago is trusted today, but not when the next week begins.
  const [SATURDAY, WEDNESDAY, NEXT_SUNDAY] = [day(10), day(14), day(18)];
  beforeEach(async () => {
    clock(day(3), "10:30");
    await start(day(11));
    await updateFoodPrefs(home, milk, { regular: false });
    await recordChange(home, { reason: "bought", foodId: chicken, grams: 600 });
    await recordChange(home, { reason: "bought", foodId: milk, grams: null });
    clock(SATURDAY, "09:00");
    await cook([grams(400, chicken), grams(100, milk)], WEDNESDAY, "Geschnetzeltes");
  });
  const asked = async () => (await getQuickCheck(home, { endDate: NEXT_SUNDAY })).map(({ name }) => name);

  test("so the list shows on Saturday what it would only show after the shop", async () => {
    expect(await stock(chicken)).toMatchObject({ grams: 600, doubtful: false });
    expect(await asked()).toEqual(["Poulet", "Milch"]);
    await start(NEXT_SUNDAY);
    const { items } = await shown(home);
    expect(read(items)).toEqual(["Poulet 400", "Milch"]);
    expect(items.map(({ atHome }) => atHome)).toMatchObject([{ grams: 600, doubtful: true }, { state: "have", doubtful: true }]);
    await expectRight(home);
    clock(day(11), "12:00");
    expect(await readList(home)).toEqual(["Poulet 400", "Milch"]);
  });

  test("but whoever has looked or bought for this list is not asked again, however late the meal is", async () => {
    await cook([grams(300, rice), grams(100, milk)], NEXT_SUNDAY, "Milchreis");
    await answerQuickCheck(home, chicken, { kind: "enough", grams: 400 });
    // Dairy is trusted for five days after a look, and the second meal is eight days ahead.
    await answerQuickCheck(home, milk, { kind: "enough", grams: null });
    expect(await asked()).toEqual(["Reis"]);
    await start(NEXT_SUNDAY);
    expect(await readList(home)).toEqual(["Reis 300"]);
    await tick("Reis");
    clock(day(12), "12:00");
    expect(await readList(home)).toEqual(["Reis 300 bought"]);
    await expectRight(home);
  });

  test("and a tick is enough, as the row does not come back at once", async () => {
    const late = await cook([grams(250, chicken)], day(24), "Curry");
    await start(day(25));
    await setItem(home, await idOf("Poulet"), "bought", { grams: 650 });
    await tick("Milch");
    expect(await readList(home)).toEqual(["Poulet 650 bought", "Milch bought"]);
    expect((await shown(home)).meals.map(({ id }) => id)).toContain(late);
    await expectRight(home);
  });

  test("a meal today is judged now, and a food without a meal as well", async () => {
    await cook([grams(100, chicken), grams(50, milk)], SATURDAY);
    await updateFoodPrefs(home, rice, { regular: true });
    await check(rice, 100);
    await start(NEXT_SUNDAY);
    expect(await readList(home)).toEqual([]);
  });

  test("'have it' says how much there is in all, as the row has counted nothing of it", async () => {
    await start(NEXT_SUNDAY);
    const id = await idOf("Poulet");
    await setItem(home, id, "have");
    expect(await gramsOf(home, chicken)).toBe(400);
    await setItem(home, id, "needed");
    expect(await gramsOf(home, chicken)).toBe(600);
    // More of the first purchase is no more of what somebody has found since.
    await setItem(home, id, "have");
    const [first] = (await ledgerOf(home)).filter(({ foodId }) => foodId === chicken);
    await voidChange(home, first!.id);
    expect(await gramsOf(home, chicken)).toBe(400);
  });
});
