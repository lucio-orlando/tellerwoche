import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { shoppingItem } from "@/db/schema/shopping";
import { addDays, timeInZurich, todayInZurich } from "@/domain/dates";
import { sumGrams } from "@/domain/grams";
import { SLOTS } from "@/domain/meal";
import { deductionsOf } from "@/domain/planned";
import { correctMeal } from "@/server/correct-meal";
import type { MemberCtx } from "@/server/ctx";
import { createFood, getFoods, savePortion, updateFoodPrefs } from "@/server/foods";
import { changeList } from "@/server/list-change";
import { setMealStatus } from "@/server/meal-status";
import { deleteMeal, getPlannedLines, saveMeal } from "@/server/plan";
import { getRecipe, removeIngredient, saveIngredient, saveRecipe } from "@/server/recipes";
import { changeRange, getClosedLists, getList } from "@/server/shopping";
import { getStock, recordChange, setTracking, voidChange } from "@/server/stock";
import { seeded } from "../unit/seeded";
import { startDatabase } from "./auth-helpers";
import { activeList, addItem, expectRight, itemsOn, newList, removeItem, setItem, shown } from "./list-helpers";
import { grams, line, newDish, newHousehold, plan } from "./plan-helpers";
import { ledgerOf } from "./stock-helpers";

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let foods: string[];

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich("2027-03-20", "07:00") });
  await db.delete(household);
  home = await newHousehold("Anna");
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  foods = [
    await createFood(home, { name: "Reis", section: "vorrat", per100g }),
    await createFood(home, { name: "Trockenhefe", section: "vorrat", per100g }),
    await createFood(home, { name: "Poulet", section: "fleisch_fisch", per100g }),
    await createFood(home, { name: "Zwiebel", section: "gemuese_fruechte", per100g }),
    await createFood(home, { name: "Milch", section: "milch_eier", per100g }),
  ];
  return () => void vi.useRealTimers();
});

const sure = ({ grams: there, doubtful }: { grams: number; doubtful: boolean }) => (doubtful ? 0 : there);

/** What a person with a notebook would add up. Doubt is left to the tests of the stock. */
async function replay(): Promise<Map<string, { grams: number; state: string | null }>> {
  const pending = deductionsOf(await getPlannedLines(home, {}), new Date());
  const rows = [...(await ledgerOf(home)), ...pending].filter(({ voidedAt }) => !voidedAt);
  rows.sort((a, b) => a.at.getTime() - b.at.getTime() || a.seq - b.seq);
  const tracking = new Map([...(await getFoods(home, foods)).values()].map((food) => [food.id, food.tracking]));
  return new Map(
    foods.map((id) => {
      let there = 0;
      let state: string | null = null;
      for (const row of rows.filter(({ foodId }) => foodId === id)) {
        if (row.mode === "set") [there, state] = [row.grams ?? 0, row.state];
        else there += row.grams!;
      }
      const isSimple = tracking.get(id) === "simple";
      return [id, { grams: isSimple ? 0 : Math.max(0, sumGrams([there])), state: isSimple ? state : null }];
    }),
  );
}

async function expectStockRight(context: string) {
  const expected = await replay();
  const stock = await getStock(home, foods);
  for (const id of foods) {
    const { grams: there, state } = stock.get(id)!;
    expect({ there, state }, context).toEqual({ there: expect.closeTo(expected.get(id)!.grams, 2), state: expected.get(id)!.state });
  }
}

test.each([1, 2, 3, 4, 5, 6])("a household over three weeks, seed %i", async (seed) => {
  const random = seeded(seed);
  const upTo = (max: number) => Math.floor(random() * (max + 1));
  const pick = <T>(some: readonly T[]): T => some[upTo(some.length - 1)]!;
  const amountOf = (foodId: string) => (foodId === foods[1] ? 0.5 + upTo(10) / 3 : 1 + upTo(3000) / 7);
  const newLine = () => {
    const foodId = pick(foods);
    return pick([
      () => grams(amountOf(foodId), foodId),
      () => grams(amountOf(foodId), foodId),
      () => line("2 davon", { quantity: { min: 2, max: 2 }, foodId }),
      () => line("Salz"),
      () => line("etwas davon", { foodId, status: "to_taste" }),
    ])();
  };
  const dishes = await Promise.all([1, 2, 3].map(() => newDish(home, Array.from({ length: 1 + upTo(4) }, newLine))));
  const today = () => todayInZurich();
  /** Purchases without the list, as long as they count. */
  const bought = new Set<string>();
  const undoable: string[] = [];
  let ticks = 0;
  const meals = () => db.select().from(plannedMeal).where(eq(plannedMeal.householdId, home.householdId));
  const items = () => db.select().from(shoppingItem).where(eq(shoppingItem.householdId, home.householdId));
  const trackingOf = async (id: string) => (await getFoods(home, [id])).get(id)!.tracking;
  const eaters = [home.personId];

  const newMeal = async () => {
    const at = { date: addDays(today(), upTo(9) - 1), slot: pick(SLOTS) };
    if (random() < 0.7) return plan(home, { ...at, recipeId: pick(dishes), eaters, servingsToCook: 1 + upTo(6) / 2 });
    const foodId = pick(foods);
    return saveMeal(home, { ...at, type: "food", foodId, gramsByPerson: { [home.personId]: amountOf(foodId) } });
  };
  const someItem = async (isWanted: (item: Awaited<ReturnType<typeof items>>[number]) => boolean = () => true) => {
    const some = (await items()).filter(isWanted).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
    return some.length > 0 ? pick(some) : null;
  };

  let activeId = "";
  const isOnScreen = ({ state, listId }: { state: string; listId: string }) => state === "needed" && listId === activeId;

  /** False if nothing has changed. */
  const ACTIONS: Record<string, () => Promise<unknown>> = {
    plan: newMeal,
    move: async () => {
      const some = (await meals()).filter(({ status, type }) => status === "planned" && type === "recipe");
      if (some.length === 0) return false;
      const { id, version, date, slot } = pick(some);
      return plan(home, { id, version, date, slot, recipeId: pick(dishes), eaters, servingsToCook: 1 + upTo(4) });
    },
    mark: async () => {
      const some = await meals();
      if (some.length === 0) return false;
      return setMealStatus(home, pick(some).id, pick(["planned", "cooked", "cooked", "skipped"]));
    },
    delete: async () => {
      const some = await meals();
      if (some.length === 0) return false;
      const { id, version } = pick(some);
      return deleteMeal(home, id, { version, withLeftovers: true });
    },
    tick: async () => {
      const item = await someItem(isOnScreen);
      const grams = item && pick([item.grams, item.grams, item.grams && item.grams / 3, item.grams && item.grams * 5]);
      if (!item || (await setItem(home, item.id, pick(["bought", "bought", "have"]), { grams })) !== "applied") return false;
      ticks++;
    },
    // A phone that has not noticed the new list.
    "tick on any list": async () => {
      const item = await someItem(({ state }) => state === "needed");
      if (!item || (await setItem(home, item.id, pick(["bought", "have"]))) !== "applied") return false;
      if (item.listId === activeId) return;
      const before = await ledgerOf(home);
      expect(await setItem(home, item.id, pick(["bought", "have"])), "a second phone").toBe("rejected: not_needed");
      expect(await ledgerOf(home), "a second phone").toEqual(before);
    },
    untick: async () => {
      const item = await someItem(({ state }) => state !== "needed");
      return item !== null && (await setItem(home, item.id, pick(["needed", "needed", "have", "bought"]))) === "applied";
    },
    "tick by mistake": async () => {
      const item = await someItem(isOnScreen);
      if (!item) return false;
      const before = await getStock(home, foods);
      for (let i = 0; i <= upTo(2); i++) {
        if ((await setItem(home, item.id, pick(["bought", "have"]))) !== "applied") return false;
        await setItem(home, item.id, "needed");
      }
      expect(await getStock(home, foods), "after a mistake").toEqual(before);
    },
    // The second one counts the first one in, which is taken back before it.
    "tick two of one food by mistake": async () => {
      const item = await someItem((some) => isOnScreen(some) && some.grams !== null);
      if (!item) return false;
      const before = await getStock(home, foods);
      await setItem(home, item.id, pick(["bought", "have"]), { grams: item.grams! / 3 });
      // A regular food that is used up asks for a whole package, but a third can be enough.
      const rest = await someItem((some) => isOnScreen(some) && some.foodId === item.foodId);
      if (rest) await setItem(home, rest.id, pick(["bought", "have"]));
      await setItem(home, item.id, "needed");
      if (rest) {
        const left = (await getStock(home, foods)).get(item.foodId!);
        expect(left, "the second one is still there").toMatchObject({ grams: expect.closeTo(rest.grams! + sure(before.get(item.foodId!)!), 2), doubtful: false });
        await setItem(home, rest.id, "needed");
      }
      expect(await getStock(home, foods), "after two mistakes").toEqual(before);
    },
    "undo with the stock": async () => {
      const item = await someItem(({ stockChangeId }) => stockChangeId !== null);
      if (!item) return false;
      await voidChange(home, item.stockChangeId!);
      const [after] = (await items()).filter(({ id }) => id === item.id);
      expect(after?.state ?? "needed").toBe("needed");
    },
    add: async () => addItem(home, (await activeList(home))!.id, pick(["Kerzen", "Zeitung", "Reis"])),
    check: async () => {
      const foodId = pick(foods);
      const isSimple = (await trackingOf(foodId)) === "simple";
      const says = isSimple ? { state: pick(["have", "low", "out"] as const) } : { grams: pick([0, amountOf(foodId), 5 * amountOf(foodId)]) };
      undoable.push(await recordChange(home, { reason: "check", foodId, ...says }));
    },
    buy: async () => {
      const foodId = pick(foods);
      const reason = pick(["bought", "scan"] as const);
      const id = await recordChange(home, { reason, foodId, grams: amountOf(foodId) });
      undoable.push(id);
      if (reason === "bought") bought.add(id);
    },
    undo: async () => {
      if (undoable.length === 0) return false;
      const id = pick(undoable);
      await voidChange(home, id);
      bought.delete(id);
    },
    "edit a recipe": async () => {
      const { ingredients, ...recipe } = await getRecipe(home, pick(dishes));
      if (random() < 0.2) return saveRecipe(home, { ...recipe, servings: pick([1, 2, 4, null]) }).then(() => saveRecipe(home, { ...recipe, version: recipe.version + 1, servings: pick([1, 2, 4]) }));
      if (random() < 0.3 || ingredients.length === 0) {
        const { originalLine, quantity, unit, foodId, status } = newLine();
        return saveIngredient(home, recipe.id, { originalLine, quantity, unit, foodId, status });
      }
      const some = pick(ingredients);
      if (random() < 0.2) return removeIngredient(home, recipe.id, some);
      const foodId = pick(foods);
      const amount = amountOf(foodId);
      return saveIngredient(home, recipe.id, { ...some, foodId, quantity: { min: amount, max: amount }, unit: "g", status: pick(["ok", "ok", "ignored"]), grams: null });
    },
    weigh: () => savePortion(home, pick(foods), pick(["stueck", "packung"]), 1 + upTo(400)),
    regular: () => updateFoodPrefs(home, pick(foods), { regular: random() < 0.6, section: pick(["vorrat", "brot"]) }),
    switch: async () => {
      const foodId = pick(foods);
      return setTracking(home, foodId, (await trackingOf(foodId)) === "simple" ? "amount" : "simple");
    },
    "new list": () => newList(home, addDays(today(), upTo(9)), random() < 0.5),
    remove: async () => {
      const item = await someItem(({ origin }) => origin === "manual");
      return item !== null && (await removeItem(home, item.id)) === "applied";
    },
    correct: async () => {
      const some = (await meals()).filter(({ type }) => type === "recipe");
      if (some.length === 0) return false;
      const { id, version, slot } = pick(some);
      const date = addDays(today(), upTo(6) - 3);
      return correctMeal(home, {
        id, version, date, slot, type: "recipe", recipeId: pick(dishes), eaters, guests: 0, servingsToCook: 1 + upTo(4),
      });
    },
    "last day": async () => {
      const { startDate } = (await activeList(home))!;
      const from = startDate > today() ? startDate : today();
      return changeRange(home, { endDate: addDays(from, upTo(7)) });
    },
    nothing: async () => false,
  };
  const often = ["plan", "plan", "plan", "plan", "plan", "plan", "plan", "plan", "move", "mark", "mark", "tick", "tick", "tick", "tick", "tick", "tick", "tick", "untick", "untick", "tick two of one food by mistake", "undo with the stock", "check", "check", "edit a recipe", "edit a recipe", "new list", "correct", "correct", "add", "remove"];
  const names = [...Object.keys(ACTIONS), ...often];

  await newList(home, addDays(today(), 5));
  /** What was on the closed lists. Only a tap changes them. */
  let closed = new Map<string, string>();
  let now = Date.now();
  for (let step = 0; step < 60; step++) {
    now += 1 + upTo(16 * 3_600_000);
    vi.setSystemTime(now);
    const { id, endDate } = (await activeList(home))!;
    // Not always at once, but nobody shops for weeks with a list that has ended.
    const name = endDate < today() && random() < 0.5 ? "new list" : pick(names);
    const context = `step ${step}, ${name}`;
    activeId = id;
    const done = await ACTIONS[name]!();
    // Time has passed as well, which only whoever looks at the list finds out if nothing else has happened.
    if (done === false) await shown(home);
    await expectRight(home, context);

    const listId = (await activeList(home))!.id;
    const before = await itemsOn(listId);
    await changeList(home, async () => {});
    expect(await itemsOn(listId), `${context}, calculated again`).toEqual(before);

    await expectStockRight(context);
    // Settling is no reason to change the list either.
    expect(await itemsOn(listId), `${context}, settled`).toEqual(before);

    const lists = await Promise.all((await getClosedLists(home)).map(({ id }) => getList(home, id)));
    const isTap = ["tick on any list", "untick", "undo with the stock", "remove"].includes(name);
    for (const { id, isClosed, items: those } of lists) {
      expect(isClosed, context).toBe(true);
      // The weights of a unit are those of now.
      const kept = JSON.stringify(those.map(({ portions: _now, ...item }) => item));
      if (!isTap) expect(kept, `${context}, a closed list`).toBe(closed.get(id) ?? kept);
      closed.set(id, kept);
    }
    closed = new Map([...closed].filter(([id]) => lists.some((list) => list.id === id)));

    const ledger = new Map((await ledgerOf(home)).map((row) => [row.id, row]));
    const all = await items();
    for (const { state, origin, foodId, stockChangeId, grams: booked } of all) {
      expect(stockChangeId !== null, context).toBe(state !== "needed" && origin === "plan" && foodId !== null);
      if (stockChangeId) expect(ledger.get(stockChangeId), context).toMatchObject({ voidedAt: null, foodId, reason: state === "have" ? "check" : "bought" });
      if (stockChangeId && state === "bought") expect(ledger.get(stockChangeId)!.grams, context).toBe(booked);
    }
    const purchases = [...ledger.values()].filter(({ reason, voidedAt }) => reason === "bought" && !voidedAt);
    const ticked = all.filter(({ state, stockChangeId }) => state === "bought" && stockChangeId);
    expect(purchases.length, `${context}, purchases`).toBe(ticked.length + bought.size);
  }
  expect(ticks, "a run without a purchase proves little").toBeGreaterThan(0);
});
