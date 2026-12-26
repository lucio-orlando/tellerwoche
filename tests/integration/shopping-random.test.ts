import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { productScan } from "@/db/schema/products";
import { shoppingItem } from "@/db/schema/shopping";
import { addDays, timeInZurich, todayInZurich } from "@/domain/dates";
import { sumGrams } from "@/domain/grams";
import { SLOTS } from "@/domain/meal";
import { deductionsOf } from "@/domain/planned";
import { countPurchases } from "@/domain/purchase";
import { correctMeal } from "@/server/correct-meal";
import type { MemberCtx } from "@/server/ctx";
import { createFood, getFoods, savePortion, updateFoodPrefs } from "@/server/foods";
import { changeList } from "@/server/list-change";
import { deleteMeal, getPlannedLines, saveMeal } from "@/server/plan";
import { getProducts, handleScan } from "@/server/products";
import { takeBackScan } from "@/server/purchases";
import { getRecipe, removeIngredient, saveIngredient, saveRecipe } from "@/server/recipes";
import { changeRange, getClosedLists, getList, NewListNeededError } from "@/server/shopping";
import { getStock, recordChange, setTracking, voidChange } from "@/server/stock";
import { seeded } from "../unit/seeded";
import { startDatabase } from "./auth-helpers";
import { activeList, addItem, expectRight, itemsOn, newList, removeItem, setItem, shown } from "./list-helpers";
import { grams, line, mark, newDish, newHousehold, plan } from "./plan-helpers";
import { newProduct, scanPackage } from "./scan-helpers";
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
  let unpacked = 0;
  const meals = () => db.select().from(plannedMeal).where(eq(plannedMeal.householdId, home.householdId));
  const items = () => db.select().from(shoppingItem).where(eq(shoppingItem.householdId, home.householdId)).orderBy(shoppingItem.createdAt, shoppingItem.id);
  const packages = async () => (await db.select().from(productScan).where(eq(productScan.householdId, home.householdId))).sort((a, b) => a.seq - b.seq);
  /** A few sizes, so that the same product comes again. */
  const scan = async (foodId = pick(foods)) => scanPackage(home, foodId, pick([0.7, 250, 500, 1000]));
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

  const purchasedOf = async (id: string) =>
    sumGrams((await ledgerOf(home)).filter(({ foodId, voidedAt, reason }) => foodId === id && !voidedAt && ["bought", "scan"].includes(reason)).map(({ grams }) => grams ?? 0));
  /** Only this package goes, and with it at most the line that it has ticked. */
  const takeBackOne = async (opId: string) => {
    const scanned = await packages();
    const { stockChangeId, takenBackAt, grams, foodId } = scanned.find((one) => one.opId === opId)!;
    const settled = async () => (await items()).filter((item) => item.state !== "needed").map(({ id }) => id).sort();
    const own = (await items()).find((item) => stockChangeId !== null && item.stockChangeId === stockChangeId)?.id;
    const alone = async () => (await packages()).filter((one) => one.stockChangeId !== null && one.opId !== opId).map((one) => one.opId);
    const before = { settled: await settled(), alone: await alone(), purchased: await purchasedOf(foodId) };
    await takeBackScan(home, opId);
    expect(await settled(), "the other lines").toEqual(before.settled.filter((id) => id !== own));
    expect(await alone(), "the packages that count by themselves").toEqual(before.alone);
    const lost = before.purchased - (await purchasedOf(foodId));
    expect(lost, "what is gone").toBeLessThanOrEqual((takenBackAt ? 0 : (grams ?? 0)) + 0.01);
  };
  /** Speaks about this one line, whatever else is ticked or scanned. */
  const correctTo = async (item: Awaited<ReturnType<typeof items>>[number]) => {
    const said = pick([item.grams!, item.grams! / 3, item.grams! * 2, 700]);
    const others = async () => (await items()).filter(({ id, state }) => id !== item.id && state !== "needed")
      .map(({ id, state, grams, listId }) => [id, state, grams, listId]).sort();
    const inStock = async () => (await getStock(home, foods)).get(item.foodId!)!.grams;
    const before = { others: await others(), stock: await inStock(), purchased: await purchasedOf(item.foodId!) };
    expect(await setItem(home, item.id, item.state, { grams: said, corrects: item.grams! })).toBe("applied");
    const [after] = (await items()).filter(({ id }) => id === item.id);
    expect(after, "a corrected tick").toMatchObject({ state: item.state, isAssumed: false, settledAt: item.settledAt, settledBy: item.settledBy, listId: item.listId });
    expect(await others(), "the other lines").toEqual(before.others);
    const [difference, change, inPurchases] = [said - item.grams!, (await inStock()) - before.stock, (await purchasedOf(item.foodId!)) - before.purchased];
    // Never in the wrong direction, and never by more than was said.
    expect(change * Math.sign(difference), "the stock").toBeGreaterThanOrEqual(-0.01);
    expect(Math.abs(change), "the stock").toBeLessThanOrEqual(Math.abs(difference) + 0.01);
    if (item.state === "bought" && difference < 0) expect(inPurchases, "what was bought").toBeCloseTo(difference, 1);
    // More can also be the packages that have ticked nothing.
    if (difference > 0) expect(after!.grams, "a corrected tick").toBeGreaterThanOrEqual(said);
    else expect(after!.grams, "a corrected tick").toBe(said);
  };

  /** The ledger says what follows from everything that was ticked and scanned. The rule has tests of its own. */
  const expectAsCounted = async (context: string) => {
    const [all, scanned] = [await items(), await packages()];
    for (const foodId of foods) {
      const ticked = all.filter((item) => item.foodId === foodId && item.tickedGrams !== null);
      const ofFood = scanned.filter((one) => one.foodId === foodId && one.grams !== null && !one.isClosed);
      const counting = ofFood.filter(({ takenBackAt }) => !takenBackAt);
      const { ticks: amounts, partOf } = countPurchases(
        ticked.map(({ id, settledAt, tickedGrams, isAssumed, afterScan }) => ({ id, at: settledAt!, grams: tickedGrams!, isAssumed, afterScan })),
        ofFood.map(({ opId, at, grams, seq, takenBackAt, fixedParts }) => ({
          id: opId, at, grams: grams!, seq, isTakenBack: takenBackAt !== null, fixed: fixedParts && new Map(Object.entries(fixedParts)),
        })),
      );
      for (const { id, grams: booked } of ticked) expect(booked, `${context}, a tick`).toBe(amounts.get(id));
      const alone = counting.filter(({ stockChangeId }) => stockChangeId !== null).map(({ opId }) => opId);
      expect(alone, `${context}, packages that count by themselves`).toEqual(counting.map(({ opId }) => opId).filter((id) => partOf.get(id)!.size === 0));
    }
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
      return mark(home, pick(some).id, pick(["planned", "cooked", "cooked", "skipped"]));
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
    "correct a tick": async () => {
      const item = await someItem(({ state, grams }) => state !== "needed" && grams !== null);
      if (!item || (await trackingOf(item.foodId!)) === "simple") return false;
      await correctTo(item);
    },
    // Nobody has ticked anything in the shop, so the packages do, as far as something is open.
    "unpack and correct": async () => {
      const item = await someItem((some) => isOnScreen(some) && some.grams !== null);
      if (!item || (await trackingOf(item.foodId!)) === "simple") return false;
      for (let i = 0; i <= 1 + upTo(2); i++) {
        vi.setSystemTime(Date.now() + 1 + upTo(3_600_000));
        await scan(item.foodId!);
      }
      for (let i = 0; i <= upTo(1); i++) {
        const [ticked] = (await items()).filter(({ id }) => id === item.id);
        if (ticked?.state === "bought") await correctTo(ticked);
        await expectAsCounted("after a correction");
      }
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
      const booked = (await items()).find(({ id }) => id === rest?.id)?.grams;
      await setItem(home, item.id, "needed");
      if (rest) {
        const left = (await getStock(home, foods)).get(item.foodId!);
        expect(left, "the second one is still there").toMatchObject({ grams: expect.closeTo(booked! + sure(before.get(item.foodId!)!), 2), doubtful: false });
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
      const id = await recordChange(home, { reason: "bought", foodId, grams: amountOf(foodId) });
      undoable.push(id);
      bought.add(id);
    },
    scan: async () => {
      const id = await scan();
      if (random() < 0.7) return;
      const before = await ledgerOf(home);
      const { productId } = (await packages()).at(-1)!;
      const { code: barcode } = (await getProducts(home)).find((one) => one.id === productId)!;
      await handleScan(home, { opId: id, barcode });
      expect(await ledgerOf(home), "the same request again").toEqual(before);
    },
    // Whoever unpacks at home scans what is ticked.
    "scan what is ticked": async () => {
      const item = await someItem(({ state, foodId, listId }) => state === "bought" && foodId !== null && listId === activeId);
      if (!item) return false;
      for (let i = 0; i <= upTo(2); i++) await scan(item.foodId!);
    },
    // Tick by tick and package by package, with everything that can come in between at home.
    "shop and unpack": async () => {
      const toBuy = () => someItem((some) => isOnScreen(some) && some.grams !== null);
      const eatMuch = async () => {
        const gramsByPerson = { [home.personId]: 3000 + amountOf(foods[0]!) };
        await saveMeal(home, { type: "food", date: addDays(today(), 1), slot: "snack", foodId: pick(foods), gramsByPerson });
      };
      const item = (await toBuy()) ?? (await eatMuch().then(toBuy));
      if (!item) return false;
      // Within one unpacking, on the next day, or too late for the tick.
      const wait = () => vi.setSystemTime(Date.now() + 1 + upTo(pick([1, 1, 1, 6, 30, 60]) * 3_600_000));
      if ((await setItem(home, item.id, "bought", { grams: item.grams! * pick([1, 1, 3]) })) !== "applied") return false;
      ticks++;
      unpacked++;
      const ids: string[] = [];
      for (let i = 0; i <= 1 + upTo(2); i++) {
        wait();
        if (random() < 0.2) await recordChange(home, { reason: "check", foodId: item.foodId!, grams: pick([100, 1000]) });
        ids.push(await scan(item.foodId!));
        await expectAsCounted("while unpacking");
      }
      wait();
      // Otherwise only time has passed, which the list finds out when somebody looks at it.
      if (random() < 0.5) await takeBackOne(pick(ids));
      else await shown(home);
    },
    "one more or less": async () => {
      const last = (await packages()).findLast(({ takenBackAt, isClosed }) => !takenBackAt && !isClosed);
      if (!last) return false;
      return random() < 0.5 ? takeBackOne(last.opId) : scanPackage(home, last.foodId, last.grams ?? 500);
    },
    "take a package back": async () => {
      const some = (await packages()).filter(({ isClosed }) => !isClosed);
      return some.length > 0 && takeBackOne(pick(some).opId);
    },
    "undo a package with the stock": async () => {
      const some = (await packages()).filter(({ stockChangeId }) => stockChangeId !== null);
      return some.length > 0 && voidChange(home, pick(some).stockChangeId!);
    },
    "scan by mistake": async () => {
      const before = { stock: await getStock(home, foods), items: await items() };
      const foodId = pick(foods);
      const ids: string[] = [];
      for (let i = 0; i <= upTo(2); i++) ids.push(await scan(foodId));
      while (ids.length > 0) await takeBackScan(home, ids.splice(upTo(ids.length - 1), 1)[0]!);
      expect(await getStock(home, foods), "after packages by mistake").toEqual(before.stock);
      const isTicked = ({ state }: { state: string }) => state !== "needed";
      expect((await items()).filter(isTicked), "what was ticked before").toEqual(before.items.filter(isTicked));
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
      const endDate = addDays(from, upTo(7));
      if (endDate <= (await shown(home)).latestEnd) return changeRange(home, { endDate });
      await expect(changeRange(home, { endDate })).rejects.toThrow(NewListNeededError);
      return false;
    },
    nothing: async () => false,
  };
  const often = ["plan", "plan", "plan", "plan", "plan", "plan", "plan", "plan", "move", "mark", "mark", "tick", "tick", "tick", "tick", "tick", "tick", "tick", "untick", "untick", "correct a tick", "correct a tick", "correct a tick", "unpack and correct", "unpack and correct", "unpack and correct", "tick two of one food by mistake", "undo with the stock", "scan", "scan", "scan what is ticked", "shop and unpack", "shop and unpack", "shop and unpack", "shop and unpack", "shop and unpack", "one more or less", "take a package back", "check", "check", "edit a recipe", "edit a recipe", "new list", "correct", "correct", "add", "remove"];
  const names = [...Object.keys(ACTIONS), ...often];

  for (const id of foods) await newProduct(home, id, 500);
  await newList(home, addDays(today(), 5));
  /** What was on the closed lists. Only a tap changes them. */
  let closed = new Map<string, string>();
  for (let step = 0; step < 60; step++) {
    vi.setSystemTime(Date.now() + 1 + upTo(16 * 3_600_000));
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

    const stored = new Map((await items()).map((item) => [item.id, item.grams]));
    const lists = await Promise.all((await getClosedLists(home)).map(({ id }) => getList(home, id)));
    const isTap = ["tick on any list", "untick", "correct a tick", "undo with the stock", "remove"].includes(name) || /scan|pack|one more/.test(name);
    for (const { id, isClosed, items: those } of lists) {
      expect(isClosed, context).toBe(true);
      // The weights of a unit are those of now, and so are the whole pieces of what was never bought.
      const kept = JSON.stringify(those.map(({ portions: _now, ...item }) => ({ ...item, grams: stored.get(item.id) })));
      if (!isTap) expect(kept, `${context}, a closed list`).toBe(closed.get(id) ?? kept);
      closed.set(id, kept);
    }
    closed = new Map([...closed].filter(([id]) => lists.some((list) => list.id === id)));

    const ledger = new Map((await ledgerOf(home)).map((row) => [row.id, row]));
    const all = await items();
    const scanned = await packages();
    const tickedBy = new Set(scanned.map(({ stockChangeId }) => stockChangeId));
    for (const { state, origin, foodId, stockChangeId, grams: booked } of all) {
      expect(stockChangeId !== null, context).toBe(state !== "needed" && origin === "plan" && foodId !== null);
      if (stockChangeId) expect(ledger.get(stockChangeId), context).toMatchObject({ voidedAt: null, foodId, reason: state === "have" ? "check" : tickedBy.has(stockChangeId) ? "scan" : "bought" });
      if (stockChangeId && state === "bought") expect(ledger.get(stockChangeId)!.grams, context).toBe(booked);
    }
    const purchases = [...ledger.values()].filter(({ reason, voidedAt }) => reason === "bought" && !voidedAt);
    const ticked = all.filter(({ state, stockChangeId }) => state === "bought" && stockChangeId && !tickedBy.has(stockChangeId));
    expect(purchases.length, `${context}, purchases`).toBe(ticked.length + bought.size);

    const alone = scanned.filter(({ stockChangeId }) => stockChangeId !== null);
    const scans = [...ledger.values()].filter(({ reason, voidedAt }) => reason === "scan" && !voidedAt);
    expect(scans.map(({ id }) => id).sort(), `${context}, packages`).toEqual(alone.map(({ stockChangeId }) => stockChangeId).sort());
    for (const { stockChangeId, grams: weight } of alone) expect(ledger.get(stockChangeId!)!.grams, context).toBe(weight);
    await expectAsCounted(context);
  }
  expect(Math.min(ticks, unpacked), "a run without a purchase proves little").toBeGreaterThan(0);

  // Without any package, only what was ticked is left.
  for (const { opId, isClosed } of await packages()) if (!isClosed) await takeBackScan(home, opId);
  await expectRight(home, "without packages");
  await expectStockRight("without packages");
  for (const { grams: counted, tickedGrams } of (await items()).filter((item) => item.tickedGrams !== null)) expect(counted).toBe(tickedGrams);
});
