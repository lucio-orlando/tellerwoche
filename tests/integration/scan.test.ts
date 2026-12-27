import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { product, productScan } from "@/db/schema/products";
import { rateLimit } from "@/db/schema/security";
import { shoppingItem, shoppingList } from "@/db/schema/shopping";
import { addDays, timeInZurich, todayInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { createFood, getFoods, updateFoodPrefs } from "@/server/foods";
import { changeList } from "@/server/list-change";
import { type Asker, type Lookup, lookupOpenFoodFacts } from "@/server/open-food-facts";
import { saveMeal } from "@/server/plan";
import { changeProduct, getProducts, handleScan } from "@/server/products";
import { correctTick, scansNow, takeBackScan } from "@/server/purchases";
import { getActiveList } from "@/server/shopping";
import { applyItemOp } from "@/server/shopping-ops";
import { getStock, recordChange, setTracking, voidChange } from "@/server/stock";
import { startDatabase, untilBlocked, whileLocked } from "./auth-helpers";
import { activeList, addItem, expectRight, itemsOn, newList, readList, setItem } from "./list-helpers";
import { newHousehold, newPerson } from "./plan-helpers";
import { link, newCode, newProduct, scanPackage } from "./scan-helpers";
import { gramsOf, ledgerOf } from "./stock-helpers";

vi.mock("@/server/open-food-facts", () => ({ lookupOpenFoodFacts: vi.fn() }));

const TODAY = "2026-12-30";
const day = (days: number) => addDays(TODAY, days);
const OATS = { name: "Haferflocken fein", packageGrams: 500, per100g: { kcal: 372, protein: 13.5, fat: 7, carbs: 58.7 }, extras: { fibre: 10, saturatedFat: 1.3 } };
const NO_EXTRAS = { fibre: null, saturatedFat: null };

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let rice: string;
let milk: string;
const lookup = vi.mocked(lookupOpenFoodFacts);

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  await db.delete(household);
  await db.delete(rateLimit);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  rice = await createFood(home, { name: "Reis", section: "vorrat", per100g });
  milk = await createFood(home, { name: "Milch", section: "milch_eier", per100g });
  lookup.mockReset();
  answers({ product: null, answered: true });
  return () => void vi.useRealTimers();
});

const SILENT = { product: null, answered: false, reason: "service", retryAfterSec: 10 } as const;
/** What the service says, if it may be asked. */
const answers = (answer: Lookup) =>
  lookup.mockImplementation(async (_code: string, { mayAsk }: Asker) => {
    const permit = await mayAsk();
    return "retryAfterSec" in permit ? { product: null, answered: false, reason: "limit", ...permit } : answer;
  });
/** Time passes between what people do. */
const later = (minutes = 1) => vi.setSystemTime(Date.now() + minutes * 60_000);
const scan = (barcode: string, opId: string = crypto.randomUUID(), ctx = home) => {
  later();
  return handleScan(ctx, { opId, barcode });
};
const packageOf = (foodId: string, grams: number) => {
  later();
  return scanPackage(home, foodId, grams);
};
const takeBack = (scanId: string) => {
  later();
  return takeBackScan(home, scanId);
};
const eat = (foodId: string, amount: number, date = day(1)) =>
  saveMeal(home, { type: "food", date, slot: "abendessen", foodId, gramsByPerson: { [home.personId]: amount } });
const start = () => newList(home, day(4));
const itemOf = async (foodId: string) => {
  const items = (await itemsOn((await activeList(home))!.id)).filter((item) => item.foodId === foodId);
  return items.find(({ state }) => state === "needed") ?? items[0]!;
};
/** Ticks the open item, as it is on the screen or with another amount. */
const tick = async (foodId: string, grams?: number) => {
  later();
  const { id } = await itemOf(foodId);
  expect(await setItem(home, id, "bought", { grams })).toBe("applied");
  return id;
};
const effectOf = async (scanId: string) => (await db.select().from(productScan).where(eq(productScan.opId, scanId)))[0]!.effect;

describe("a product that the household has scanned before", () => {
  test("is booked with its weight, without asking anybody", async () => {
    const barcode = await newProduct(home, rice, 500, "Basmati");
    const opId = crypto.randomUUID();
    expect(await scan(barcode, opId)).toEqual({
      result: "booked", scanId: opId, product: { id: expect.any(String), name: "Basmati" }, food: { id: rice, name: "Reis" }, grams: 500, list: "none",
    });
    expect(await gramsOf(home, rice)).toBe(500);
    expect(lookup).not.toHaveBeenCalled();
  });

  test("is found by every way of writing its code", async () => {
    await link(home, { barcode: "0036000291452", food: { id: rice } });
    expect(await scan("036000 291452")).toMatchObject({ result: "booked" });
  });

  test("counts once per request, which always gets the same answer", async () => {
    await eat(rice, 300);
    await start();
    const [barcode, opId] = [await newProduct(home, rice, 500), crypto.randomUUID()];
    const first = await scan(barcode, opId);
    expect(first).toMatchObject({ result: "booked", list: "ticked" });
    expect(await scan(barcode, opId)).toEqual(first);
    expect(await scan(barcode, opId.toUpperCase())).toEqual(first);
    expect(await gramsOf(home, rice)).toBe(500);
    await takeBack(opId);
    expect(await scan(barcode, opId)).toEqual(first);
    expect(await gramsOf(home, rice)).toBe(0);
  });

  test("makes a food that is only tracked as there or not `have`, with or without a weight", async () => {
    await recordChange(home, { reason: "check", foodId: milk, state: "low" });
    const id = await packageOf(milk, 1000);
    expect((await getStock(home, [milk])).get(milk)).toMatchObject({ state: "have", grams: 0 });
    expect(await scan(await newProduct(home, milk, null))).toMatchObject({ result: "booked", grams: null });
    expect((await ledgerOf(home)).filter(({ reason }) => reason === "scan")).toHaveLength(2);
    await takeBack(id);
    expect((await getStock(home, [milk])).get(milk)).toMatchObject({ state: "have" });
  });

  test("without a weight asks for it, and books nothing", async () => {
    const barcode = await newProduct(home, rice, null, "Basmati");
    expect(await scan(barcode)).toEqual({
      result: "needs_weight", code: barcode, product: { id: expect.any(String), name: "Basmati" }, food: { id: rice, name: "Reis" },
    });
    expect(await ledgerOf(home)).toEqual([]);
  });

  test("tells the last package to the list, for a regular food that is used up", async () => {
    await updateFoodPrefs(home, rice, { regular: true });
    await recordChange(home, { reason: "check", foodId: rice, grams: 0 });
    await start();
    expect(await readList(home)).toEqual(["Reis 500"]);
    await tick(rice);
    await packageOf(rice, 750);
    later();
    await recordChange(home, { reason: "check", foodId: rice, grams: 0 });
    expect((await itemOf(rice)).grams).toBe(750);
  });
});

describe("a new product", () => {
  test("comes with what the package says and a suggestion, and nothing is booked", async () => {
    const oats = await createFood(home, { name: "Haferflocken", section: "vorrat", per100g: OATS.per100g });
    answers({ product: OATS, answered: true });
    const barcode = newCode();
    expect(await scan(barcode)).toEqual({
      result: "needs_food", code: barcode, name: OATS.name, grams: 500, per100g: OATS.per100g, extras: OATS.extras,
      suggestion: { id: oats, name: "Haferflocken", confidence: expect.stringMatching("exact|fuzzy") },
    });
    expect(lookup).toHaveBeenCalledExactlyOnceWith(barcode, { household: home.householdId, mayAsk: expect.any(Function) });
    expect(await db.$count(product)).toBe(0);
    expect(await db.$count(productScan)).toBe(0);
  });

  test("may lack everything", async () => {
    answers({ product: { name: null, packageGrams: null, per100g: {}, extras: NO_EXTRAS }, answered: true });
    const barcode = newCode();
    expect(await scan(barcode)).toEqual({ result: "needs_food", code: barcode, name: null, grams: null, per100g: {}, extras: NO_EXTRAS, suggestion: null });
  });

  test("that nobody knows is told apart from a service that cannot be reached", async () => {
    const barcode = newCode();
    expect(await scan(barcode)).toEqual({ result: "unknown", code: barcode });
    answers(SILENT);
    expect(await scan(barcode)).toEqual({ result: "not_reached", code: barcode, reason: "service", retryAfterSec: 10 });
  });

  test("is no label of the shop, which nobody is asked about, and a wrong number is refused", async () => {
    expect(await scan("2100000012343")).toEqual({ result: "shop_label" });
    for (const barcode of ["7610200337451", "", "1".repeat(41), "x"]) await expect(scan(barcode), barcode).rejects.toThrow(ZodError);
    await expect(scan(newCode(), "1")).rejects.toThrow(ZodError);
    expect(lookup).not.toHaveBeenCalled();
  });

  test("is asked for at most ten times a minute by one household, and by others all the same", async () => {
    vi.setSystemTime(Date.now());
    const beat = { ...home, personId: await newPerson(home, "Beat") };
    const ask = (ctx = home) => handleScan(ctx, { opId: crypto.randomUUID(), barcode: newCode() });
    for (let i = 0; i < 10; i++) {
      expect(await ask(i % 2 ? home : beat)).toMatchObject({ result: "unknown" });
      vi.setSystemTime(Date.now() + 1000);
    }
    // The first question was ten seconds ago.
    for (const ctx of [home, beat]) expect(await ask(ctx)).toMatchObject({ result: "not_reached", reason: "limit", retryAfterSec: 50 });
    expect(await ask(neighbours)).toMatchObject({ result: "unknown" });
    // What is known needs no question.
    expect(await handleScan(home, { opId: crypto.randomUUID(), barcode: await newProduct(home, rice, 500) })).toMatchObject({ result: "booked" });
    vi.setSystemTime(Date.now() + 50_000);
    expect(await ask()).toMatchObject({ result: "unknown" });
  });

  test("is asked for at most 300 times a day by one person", async () => {
    const ask = () => handleScan(home, { opId: crypto.randomUUID(), barcode: newCode() });
    for (let i = 0; i < 300; i++) {
      later(1);
      expect(await ask()).toMatchObject({ result: "unknown" });
    }
    later(1);
    expect(await ask()).toMatchObject({ result: "not_reached", reason: "limit", retryAfterSec: (24 * 60 - 300) * 60 });
    expect(await handleScan({ ...home, personId: await newPerson(home, "Beat") }, { opId: crypto.randomUUID(), barcode: newCode() })).toMatchObject({ result: "unknown" });
    later(20 * 60);
    expect(await ask()).toMatchObject({ result: "unknown" });
  });

  test("keeps nobody waiting who does something else while the service is asked", async () => {
    let answer = (_lookup: Lookup) => {};
    lookup.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const waiting = scan(newCode());
    await vi.waitUntil(() => lookup.mock.calls.length === 1);
    const idle = sql`select 1 from pg_stat_activity
      where application_name = current_setting('application_name') and state like 'idle in transaction%'`;
    expect(await db.execute(idle)).toHaveLength(0);
    await recordChange(home, { reason: "check", foodId: rice, grams: 5 });
    answer({ product: OATS, answered: true });
    expect(await waiting).toMatchObject({ result: "needs_food" });
  });

  test("is booked if somebody has linked it while the service was asked", async () => {
    let answer = (_lookup: Lookup) => {};
    lookup.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const barcode = newCode();
    const waiting = scan(barcode);
    await vi.waitUntil(() => lookup.mock.calls.length === 1);
    await link(home, { barcode, food: { id: rice } });
    answer(SILENT);
    expect(await waiting).toMatchObject({ result: "booked", grams: 500 });
    expect(await gramsOf(home, rice)).toBe(1000);
  });
});

describe("linking a product", () => {
  test("saves it, and books the scan that waits for it", async () => {
    await eat(rice, 300);
    await start();
    const [barcode, opId] = [newCode(), crypto.randomUUID()];
    const booked = await link(home, { opId, barcode, name: "  Basmati \n Reis\u202e ", food: { id: rice } });
    expect(booked).toEqual({
      result: "booked", scanId: opId, product: { id: expect.any(String), name: "Basmati Reis" }, food: { id: rice, name: "Reis" }, grams: 500, list: "ticked",
    });
    expect(await link(home, { opId, barcode, food: { id: rice } })).toEqual(booked);
    expect(await scan(barcode, opId)).toEqual(booked);
    expect(await gramsOf(home, rice)).toBe(500);
    expect(await scan(barcode)).toMatchObject({ result: "booked", grams: 500 });
    await expectRight(home);
  });

  test("gives it the name of the food if it has none", async () => {
    expect(await link(home, { name: null, food: { id: rice } })).toMatchObject({ product: { name: "Reis" } });
  });

  test("asks for the weight only if the food needs one, and then keeps it", async () => {
    const [barcode, opId] = [newCode(), crypto.randomUUID()];
    expect(await link(home, { grams: null, food: { id: milk } })).toMatchObject({ result: "booked", grams: null });
    expect(await link(home, { opId, barcode, grams: null, food: { id: rice } })).toMatchObject({ result: "needs_weight", code: barcode });
    expect(await gramsOf(home, rice)).toBe(0);
    expect(await link(home, { opId, barcode, grams: 400, food: { id: rice } })).toMatchObject({ result: "booked", scanId: opId, grams: 400 });
    expect(await scan(barcode)).toMatchObject({ result: "booked", grams: 400 });
  });

  test("creates an own food with the values of the package", async () => {
    const oats = { name: "Haferflocken", section: "vorrat", per100g: OATS.per100g, extras: OATS.extras } as const;
    const booked = await link(home, { food: oats });
    if (booked.result !== "booked") throw new Error("Not booked");
    const created = (await getFoods(home, [booked.food.id])).get(booked.food.id);
    expect(created).toMatchObject({ ...oats, ownedByHousehold: true, tracking: "amount" });
    expect(await gramsOf(home, booked.food.id)).toBe(500);
  });

  test("refuses values that are not known, which are never 0, and creates nothing", async () => {
    const before = await db.$count(food);
    const { kcal: _unknown, ...per100g } = OATS.per100g;
    const wrong = [per100g, { ...per100g, kcal: null }, { ...per100g, kcal: Number.NaN }, { ...per100g, kcal: 1500 }];
    for (const values of wrong) {
      const refused = link(home, { food: { name: "Hafer", section: "vorrat", per100g: values as never } });
      await expect(refused).rejects.toMatchObject({ issues: [{ path: ["per100g", "kcal"] }] });
    }
    expect(await db.$count(food)).toBe(before);
    expect(await db.$count(product)).toBe(0);
  });

  test("asks again before a food has no values at all", async () => {
    const water = { name: "Mineralwasser", section: "vorrat", per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0 } } as const;
    const before = await db.$count(food);
    expect(await link(home, { food: water })).toEqual({ result: "no_values" });
    expect(await db.$count(food)).toBe(before);
    expect(await link(home, { food: { ...water, areValuesSure: true } })).toMatchObject({ result: "booked" });
  });

  test("asks again if the energy does not fit the rest, as with kilojoules", async () => {
    const rum = { name: "Rum", section: "getraenke", per100g: { kcal: 231, protein: 0, fat: 0, carbs: 0 } } as const;
    const before = await db.$count(food);
    expect(await link(home, { food: rum })).toEqual({ result: "odd_energy" });
    expect(await db.$count(food)).toBe(before);
    expect(await link(home, { food: { ...rum, areValuesSure: true } })).toMatchObject({ result: "booked" });
  });

  test("refuses weights and names that cannot be, and labels of the shop", async () => {
    const wrong = [{ grams: 0 }, { grams: -5 }, { grams: 50_001 }, { grams: Number.NaN }, { name: "x".repeat(101) }, { name: "\u0007 " }, { barcode: "2100000012343" }];
    for (const input of wrong) await expect(link(home, { ...input, food: { id: rice } }), JSON.stringify(input)).rejects.toThrow(ZodError);
    expect(await db.$count(product)).toBe(0);
  });

  test("that somebody else has linked meanwhile books theirs, and creates no second food", async () => {
    const barcode = newCode();
    await link(home, { barcode, food: { id: rice }, name: "Basmati" });
    const before = await db.$count(food);
    const own = { name: "Risotto", section: "vorrat", per100g: OATS.per100g } as const;
    expect(await link(home, { barcode, grams: 900, food: own })).toMatchObject({ product: { name: "Basmati" }, food: { id: rice }, grams: 500 });
    expect(await db.$count(food)).toBe(before);
    expect(await getProducts(home)).toHaveLength(1);
  });

  test("is refused for a request that has booked another package, and saves nothing", async () => {
    const [barcode, opId] = [newCode(), crypto.randomUUID()];
    await link(home, { opId, barcode, food: { id: rice } });
    const [foods, own] = [await db.$count(food), { name: "Risotto", section: "vorrat", per100g: OATS.per100g } as const];
    for (const chosen of [{ id: rice }, own]) await expect(link(home, { opId, food: chosen })).rejects.toThrow(ConflictError);
    await expect(scan(await newProduct(home, rice, 900), opId)).rejects.toThrow(ConflictError);
    await expect(scan(newCode(), opId)).rejects.toThrow(ConflictError);
    expect([await db.$count(food), await db.$count(product), await gramsOf(home, rice)]).toEqual([foods, 2, 500]);
    expect(lookup).not.toHaveBeenCalled();
  });

  test("two people at once make one product and two packages", async () => {
    const barcode = newCode();
    const foods = [{ id: rice }, { name: "Risotto", section: "vorrat" as const, per100g: OATS.per100g }];
    let both: Promise<unknown[]> = Promise.resolve([]);
    await whileLocked(sql`select 1 from household where id = ${home.householdId} for update`, async (waiting) => {
      both = Promise.all(foods.map((chosen) => link(home, { barcode, food: chosen })));
      await waiting(2);
    });
    const [one, other] = await both;
    expect(one).toMatchObject({ result: "booked" });
    expect(other).toMatchObject({ result: "booked", food: (one as { food: unknown }).food });
    expect(await db.$count(product)).toBe(1);
    expect(await db.$count(productScan)).toBe(2);
  });
});

describe("a food that was ticked on the active list", () => {
  test("as shown is replaced by the first package, and the next ones add up", async () => {
    await eat(rice, 300);
    await start();
    const id = await tick(rice);
    const first = await packageOf(rice, 500);
    expect(await gramsOf(home, rice)).toBe(500);
    expect(await itemOf(rice)).toMatchObject({ id, state: "bought", grams: 500, settledBy: home.personId });
    // It is not what the person has ticked any more.
    expect((await getActiveList(home))!.items).toMatchObject([{ id, isCorrected: true }]);
    const second = await packageOf(rice, 500);
    expect(await gramsOf(home, rice)).toBe(1000);
    expect([await effectOf(first), await effectOf(second)]).toEqual(["counted", "counted"]);
    expect(await readList(home)).toEqual(["Reis 1000 bought"]);
    await expectRight(home);
  });

  test("as shown counts the smaller package, and the rest is open again", async () => {
    await eat(rice, 300);
    await start();
    await tick(rice);
    await packageOf(rice, 200);
    expect((await readList(home)).toSorted()).toEqual(["Reis 100", "Reis 200 bought"]);
  });

  test("with an amount that somebody said adds nothing until the packages are more", async () => {
    await eat(rice, 300);
    await start();
    await tick(rice, 1000);
    const effects = [];
    const amounts = [];
    for (let i = 0; i < 3; i++) {
      effects.push(await effectOf(await packageOf(rice, 600)));
      amounts.push(await gramsOf(home, rice));
    }
    expect(amounts).toEqual([1000, 1200, 1800]);
    expect(effects).toEqual(["included", "counted", "counted"]);
    await expectRight(home);
  });

  test("with the amount that is shown counts as said, unless the screen says that nobody has", async () => {
    for (const isAssumed of [undefined, false, true]) {
      later(7 * 24 * 60);
      await recordChange(home, { reason: "check", foodId: rice, grams: 0 });
      await eat(rice, 300, addDays(todayInZurich(), 1));
      await newList(home, addDays(todayInZurich(), 1));
      const { id } = await itemOf(rice);
      await applyItemOp(home, { opId: crypto.randomUUID(), at: new Date().toISOString(), kind: "set_state", itemIds: [id], state: "bought", grams: 300, isAssumed });
      await packageOf(rice, 200);
      expect(await gramsOf(home, rice), String(isAssumed)).toBe(isAssumed ? 200 : 300);
    }
  });

  test("twice counts the packages for both", async () => {
    await eat(rice, 300);
    await start();
    const first = await tick(rice);
    await eat(rice, 200, day(2));
    const second = await tick(rice);
    const id = await packageOf(rice, 1000);
    expect(await gramsOf(home, rice)).toBe(1000);
    const amounts = async () => Object.fromEntries((await itemsOn((await activeList(home))!.id)).map((item) => [item.id, item.grams]));
    expect(await amounts()).toEqual({ [first]: 600, [second]: 400 });
    await takeBack(id);
    expect(await amounts()).toEqual({ [first]: 300, [second]: 200 });
    await expectRight(home);
  });

  test("after the package is another purchase", async () => {
    await eat(rice, 1000);
    await start();
    await packageOf(rice, 500);
    await tick(rice);
    expect(await gramsOf(home, rice)).toBe(1000);
    await packageOf(rice, 700);
    expect(await gramsOf(home, rice)).toBe(1200);
  });

  test("and then looked at is not bought a second time by scanning it", async () => {
    await eat(rice, 300);
    await start();
    await tick(rice);
    later();
    await recordChange(home, { reason: "check", foodId: rice, grams: 500 });
    const packages = [await packageOf(rice, 500), await packageOf(rice, 500)];
    expect(await gramsOf(home, rice)).toBe(500);
    expect(await itemOf(rice)).toMatchObject({ grams: 1000 });
    // The stock is as somebody has seen it, whatever is in the packages.
    for (const id of packages) expect(await effectOf(id)).toBe("included");
    later(3 * 60);
    await packageOf(rice, 400);
    expect(await gramsOf(home, rice)).toBe(900);
  });

  test("and then looked at by mistake counts all packages once that is undone", async () => {
    await eat(rice, 300);
    await start();
    await tick(rice);
    later();
    const look = await recordChange(home, { reason: "check", foodId: rice, grams: 100 });
    await packageOf(rice, 500);
    await packageOf(rice, 500);
    expect(await gramsOf(home, rice)).toBe(100);
    await voidChange(home, look);
    expect(await gramsOf(home, rice)).toBe(1000);
    await expectRight(home);
  });

  test("as `have it` was no purchase, so a package comes on top", async () => {
    await eat(rice, 300);
    await start();
    later();
    await setItem(home, (await itemOf(rice)).id, "have");
    await packageOf(rice, 500);
    expect(await gramsOf(home, rice)).toBe(800);
  });

  test("is unpacked on the next evening, with another list by then", async () => {
    await eat(rice, 300);
    await start();
    await tick(rice);
    await start();
    later(28 * 60);
    await packageOf(rice, 500);
    expect(await gramsOf(home, rice)).toBe(500);
    await expectRight(home);
  });

  test("is bought again on a second trip after eight hours", async () => {
    await eat(rice, 300);
    await start();
    await tick(rice);
    await packageOf(rice, 500);
    later();
    await recordChange(home, { reason: "check", foodId: rice, grams: 500 });
    await eat(rice, 1200, day(2));
    expect((await readList(home)).toSorted()).toEqual(["Reis 1000", "Reis 500 bought"]);
    later(8 * 60);
    const second = await packageOf(rice, 1000);
    expect(await gramsOf(home, rice)).toBe(1500);
    expect(await effectOf(second)).toBe("ticked");
    expect((await readList(home)).toSorted()).toEqual(["Reis 1000 bought", "Reis 500 bought"]);
    await expectRight(home);
  });

  test("keeps waiting for its packages if the only one was scanned by mistake", async () => {
    await eat(rice, 300);
    await start();
    await tick(rice);
    const mistake = await packageOf(rice, 900);
    await takeBack(mistake);
    later(5 * 60);
    await packageOf(rice, 500);
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test.each([
    { noticed: "before", stock: 500, lines: ["Reis 500 bought"] },
    // Nobody knows by then what the second package was, so nothing of it may get lost.
    { noticed: "after", stock: 800, lines: ["Reis 300 bought"] },
  ])("by mistake, which is noticed $noticed the next unpacking: $stock g", async ({ noticed, stock, lines }) => {
    await eat(rice, 300);
    await start();
    await tick(rice);
    const mistake = await packageOf(rice, 900);
    later(5 * 60);
    if (noticed === "before") await takeBack(mistake);
    await packageOf(rice, 500);
    if (noticed === "after") await takeBack(mistake);
    expect(await gramsOf(home, rice)).toBe(stock);
    expect(await readList(home)).toEqual(lines);
    await expectRight(home);
  });

  test("before the tracking was switched, there and back, takes no package of today", async () => {
    await eat(rice, 300);
    await start();
    await tick(rice);
    for (const tracking of ["simple", "amount"] as const) {
      later();
      await setTracking(home, rice, tracking);
    }
    await packageOf(rice, 500);
    expect((await getStock(home, [rice])).get(rice)).toMatchObject({ grams: 500, doubtful: false });
  });
});

describe("a food that is open on the active list", () => {
  test("is ticked by the package, and what is still missing stays open", async () => {
    await eat(rice, 800);
    await start();
    const { id } = await itemOf(rice);
    expect(await effectOf(await packageOf(rice, 500))).toBe("ticked");
    expect((await readList(home)).toSorted()).toEqual(["Reis 300", "Reis 500 bought"]);
    const items = await itemsOn((await activeList(home))!.id);
    expect(items.find((item) => item.id === id)).toMatchObject({ state: "bought", settledBy: home.personId, settledAt: new Date(), tickedGrams: null });
    await expectRight(home);
  });

  test("is ticked without an amount if it is only tracked as there or not", async () => {
    await recordChange(home, { reason: "check", foodId: milk, state: "out" });
    await eat(milk, 100);
    await start();
    const id = await packageOf(milk, 1000);
    expect(await readList(home)).toEqual(["Milch bought"]);
    await takeBack(id);
    expect(await readList(home)).toEqual(["Milch"]);
  });

  test("is not a manual item with the same text", async () => {
    await start();
    await addItem(home, (await activeList(home))!.id, "Reis");
    expect(await effectOf(await packageOf(rice, 500))).toBe("none");
    expect(await readList(home)).toEqual(["Reis"]);
  });
});

describe("taking a package back", () => {
  test("restores the tick that was there, and opens an item that the package has ticked", async () => {
    await eat(rice, 300);
    await start();
    const id = await tick(rice);
    const scanned = await packageOf(rice, 500);
    await takeBack(scanned);
    expect(await itemOf(rice)).toMatchObject({ id, state: "bought", grams: 300 });
    later();
    await setItem(home, id, "needed");
    const again = await packageOf(rice, 500);
    expect(await itemOf(rice)).toMatchObject({ state: "bought", grams: 500 });
    await takeBack(again);
    expect(await itemOf(rice)).toMatchObject({ state: "needed", grams: 300, settledAt: null });
    expect(await gramsOf(home, rice)).toBe(0);
    await expectRight(home);
  });

  test("twice is harmless", async () => {
    const id = await packageOf(rice, 500);
    await takeBack(id);
    const before = await ledgerOf(home);
    await takeBack(id);
    expect(await ledgerOf(home)).toEqual(before);
  });

  test("that is not the last one leaves the others", async () => {
    await eat(rice, 1000);
    await start();
    await tick(rice, 300);
    const first = await packageOf(rice, 500);
    const second = await packageOf(rice, 400);
    expect((await readList(home)).toSorted()).toEqual(["Reis 100", "Reis 900 bought"]);
    await takeBack(first);
    expect(await gramsOf(home, rice)).toBe(400);
    expect((await readList(home)).toSorted()).toEqual(["Reis 400 bought", "Reis 600"]);
    await takeBack(second);
    expect(await gramsOf(home, rice)).toBe(300);
    await expectRight(home);
  });

  test("corrects what somebody has said to have beside it", async () => {
    await eat(rice, 1000);
    await start();
    await tick(rice, 300);
    const scanned = await packageOf(rice, 500);
    later();
    await setItem(home, (await itemOf(rice)).id, "have", { grams: 200 });
    expect(await gramsOf(home, rice)).toBe(700);
    await takeBack(scanned);
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test("is refused once the food is tracked in another way", async () => {
    const id = await packageOf(rice, 500);
    await setTracking(home, rice, "simple");
    await expect(takeBack(id)).rejects.toThrow(ConflictError);
  });

  test("of nobody or of others is not found", async () => {
    const id = await packageOf(rice, 500);
    await expect(takeBackScan(neighbours, id)).rejects.toThrow(NotFoundError);
    await expect(takeBackScan(home, crypto.randomUUID())).rejects.toThrow(NotFoundError);
    expect(await gramsOf(home, rice)).toBe(500);
  });
});

describe("an item that is unticked, or undone with the stock", () => {
  test.each(["list", "stock"])("takes its packages with it, and leaves the others (%s)", async (where) => {
    await eat(rice, 300);
    await start();
    const id = await tick(rice);
    const mine = await packageOf(rice, 500);
    later(4 * 60);
    const other = await packageOf(rice, 400);
    later();
    if (where === "list") expect(await setItem(home, id, "needed")).toBe("applied");
    else await voidChange(home, (await itemOf(rice)).stockChangeId!);
    expect(await gramsOf(home, rice)).toBe(400);
    const taken = await db.select().from(productScan).where(eq(productScan.opId, mine));
    expect(taken[0]).toMatchObject({ takenBackAt: expect.any(Date), stockChangeId: null });
    await takeBack(mine);
    await takeBack(other);
    expect(await gramsOf(home, rice)).toBe(0);
    expect(await readList(home)).toEqual(["Reis 300"]);
    await expectRight(home);
  });

  test("and was ticked by a package takes that back", async () => {
    await eat(rice, 300);
    await start();
    const scanned = await packageOf(rice, 500);
    later();
    await setItem(home, (await itemOf(rice)).id, "needed");
    expect(await gramsOf(home, rice)).toBe(0);
    await takeBack(scanned);
    expect(await readList(home)).toEqual(["Reis 300"]);
  });
});

describe("what a screen shows as booked", () => {
  const now = (...opIds: string[]) => scansNow(home, { opIds, foodIds: [rice, milk] });

  test.each(["list", "stock"])("counts no longer once it is undone with the %s, and the list is open until it is ticked again", async (where) => {
    await eat(rice, 300);
    await start();
    const scanned = await packageOf(rice, 500);
    const other = await packageOf(milk, 1000);
    expect(await now(scanned, other)).toEqual({ counting: expect.arrayContaining([scanned, other]), changedFoods: [], openFoods: [] });
    later();
    if (where === "list") await setItem(home, (await itemOf(rice)).id, "needed");
    else await voidChange(home, (await itemOf(rice)).stockChangeId!);
    expect(await now(scanned, other)).toEqual({ counting: [other], changedFoods: [rice], openFoods: [rice] });
    await tick(rice);
    expect(await now(scanned, other)).toEqual({ counting: [other], changedFoods: [rice], openFoods: [] });
  });

  test("counts no longer if somebody corrects the item to less", async () => {
    await eat(rice, 300);
    await start();
    const first = await tick(rice, 300);
    await eat(rice, 500, day(2));
    const second = await tick(rice, 500);
    const [own, other] = [await packageOf(rice, 300), await packageOf(rice, 700)];
    later();
    await setItem(home, second, "bought", { grams: 600, corrects: 700 });
    expect(await now(own, other)).toEqual({ counting: [own], changedFoods: [rice], openFoods: [] });
    later();
    await setItem(home, first, "bought", { grams: 100, corrects: 300 });
    // What is still missing by now is open beside it.
    expect(await now(own, other)).toEqual({ counting: [], changedFoods: [rice], openFoods: [rice] });
  });

  test("is not open on the list only because an old one was", async () => {
    await eat(rice, 300);
    await start();
    expect((await now()).openFoods).toEqual([rice]);
    await db.update(shoppingList).set({ closedAt: new Date() });
    expect((await now()).openFoods).toEqual([]);
  });

  test("says nothing about the packages and lists of others", async () => {
    await eat(rice, 300);
    await start();
    const scanned = await packageOf(milk, 1000);
    expect(await scansNow(neighbours, { opIds: [scanned], foodIds: [rice, milk] })).toEqual({ counting: [], changedFoods: [], openFoods: [] });
    await expect(scansNow(home, { opIds: ["1"], foodIds: [] })).rejects.toThrow(ZodError);
    await expect(scansNow(home, { opIds: Array(501).fill(scanned), foodIds: [] })).rejects.toThrow(ZodError);
  });
});

describe("a corrected amount", () => {
  const correct = async (id: string, corrects: number, grams: number) => {
    later();
    expect(await setItem(home, id, "bought", { grams, corrects })).toBe("applied");
  };
  const isTakenBack = async (scanId: string) => (await db.select().from(productScan).where(eq(productScan.opId, scanId)))[0]!.takenBackAt !== null;

  test("keeps the packages that are scanned already, and those that follow", async () => {
    await eat(rice, 300);
    await start();
    const id = await tick(rice);
    const packages = [await packageOf(rice, 500)];
    await correct(id, 500, 1200);
    expect(await gramsOf(home, rice)).toBe(1200);
    packages.push(await packageOf(rice, 500));
    expect(await gramsOf(home, rice)).toBe(1200);
    packages.push(await packageOf(rice, 500));
    expect(await gramsOf(home, rice)).toBe(1500);
    for (const scanned of packages) await takeBack(scanned);
    expect(await gramsOf(home, rice)).toBe(1200);
    await expectRight(home);
  });

  test("waits for its packages as long as the tick, and not anew", async () => {
    await eat(rice, 300, day(4));
    await start();
    const id = await tick(rice, 300);
    later(47 * 60);
    await correct(id, 300, 400);
    later(2 * 60);
    await packageOf(rice, 500);
    expect(await gramsOf(home, rice)).toBe(900);
  });

  test("of less than the packages is the last word, and takes them back", async () => {
    await eat(rice, 300);
    await start();
    const id = await tick(rice);
    const packages = [await packageOf(rice, 500), await packageOf(rice, 500)];
    await correct(id, 1000, 600);
    expect(await gramsOf(home, rice)).toBe(600);
    expect(await readList(home)).toEqual(["Reis 600 bought"]);
    for (const scanned of packages) expect(await isTakenBack(scanned)).toBe(true);
    await expectRight(home);
  });

  test("of one of two purchases leaves the other its packages", async () => {
    await eat(rice, 300);
    await start();
    const first = await tick(rice, 300);
    await eat(rice, 500, day(2));
    const second = await tick(rice, 500);
    const [own, other] = [await packageOf(rice, 300), await packageOf(rice, 700)];
    expect(await gramsOf(home, rice)).toBe(1000);
    await correct(second, 700, 600);
    expect(await gramsOf(home, rice)).toBe(900);
    expect([await isTakenBack(own), await isTakenBack(other)]).toEqual([false, true]);
    expect((await readList(home)).toSorted()).toEqual(["Reis 300 bought", "Reis 600 bought"]);
    await correct(first, 300, 350);
    expect(await gramsOf(home, rice)).toBe(950);
    await expectRight(home);
  });

  test.each([1000, 1200])("of what a package has ticked counts %d g for all packages of that unpacking", async (grams) => {
    await eat(rice, 300);
    await start();
    const packages = [await packageOf(rice, 500), await packageOf(rice, 500)];
    const { id } = await itemOf(rice);
    await correct(id, 500, grams);
    expect(await gramsOf(home, rice)).toBe(grams);
    expect(await itemOf(rice)).toMatchObject({ state: "bought", grams, tickedGrams: grams });
    const counting = (await ledgerOf(home)).filter(({ voidedAt }) => !voidedAt);
    expect(counting).toMatchObject([{ reason: "bought", grams }]);
    for (const scanned of packages) {
      expect(await isTakenBack(scanned)).toBe(false);
      await takeBack(scanned);
    }
    expect(await gramsOf(home, rice)).toBe(grams);
    await expectRight(home);
  });

  test("of what a package has ticked has nothing to do with a package from before", async () => {
    await packageOf(rice, 400);
    later(5 * 60);
    await eat(rice, 700, day(2));
    await start();
    await packageOf(rice, 500);
    await correct((await itemOf(rice)).id, 500, 1000);
    expect(await gramsOf(home, rice)).toBe(1400);
    await expectRight(home);
  });

  test("is refused if the item is one of another food", async () => {
    await eat(rice, 500);
    await start();
    await tick(rice);
    const item = await itemOf(rice);
    const millet = await createFood(home, { name: "Hirse", section: "vorrat", per100g: OATS.per100g });
    const food = { id: millet, section: "vorrat", tracking: "amount" } as const;
    await expect(changeList(home, (tx) => correctTick(tx, home, food, item, 100))).rejects.toThrow(NotFoundError);
    expect(await itemOf(rice)).toEqual(item);
  });

  test("of one package, corrected to more, is not bought again by scanning the next one", async () => {
    await eat(rice, 300);
    await start();
    await packageOf(rice, 500);
    await correct((await itemOf(rice)).id, 500, 1000);
    await packageOf(rice, 500);
    expect(await gramsOf(home, rice)).toBe(1000);
  });

  test("that is the same as nobody has said is said from then on", async () => {
    await eat(rice, 300);
    await start();
    const id = await tick(rice);
    const before = await ledgerOf(home);
    await correct(id, 300, 300);
    expect(await ledgerOf(home)).toEqual(before);
    await packageOf(rice, 200);
    expect(await gramsOf(home, rice)).toBe(300);
    // Another phone that only repeats what the list shows does not change that.
    await setItem(home, id, "bought");
    await packageOf(rice, 50);
    expect(await gramsOf(home, rice)).toBe(300);
  });

  test("that is what the packages were stays without them", async () => {
    await eat(rice, 300);
    await start();
    const id = await tick(rice, 300);
    const scanned = await packageOf(rice, 500);
    await correct(id, 500, 500);
    await takeBack(scanned);
    expect(await gramsOf(home, rice)).toBe(500);
  });
});

describe("a correction speaks about the line as the person saw it", () => {
  const booked = async () => Object.fromEntries((await itemsOn((await activeList(home))!.id)).flatMap(({ id, state, grams }) => (state === "needed" ? [] : [[id, grams]])));
  const correct = async (id: string, grams: number) => {
    later();
    const { [id]: corrects, ...others } = await booked();
    expect(await setItem(home, id, "bought", { grams, corrects: corrects! })).toBe("applied");
    const { [id]: _corrected, ...after } = await booked();
    expect(after, "the other lines").toEqual(others);
    await expectRight(home);
  };
  /** Two packages of 500 g. The second one ticks another line if so much is needed. */
  const scanTwice = async (needed: number) => {
    await eat(rice, needed);
    await start();
    const packages = [await packageOf(rice, 500)];
    const id = Object.keys(await booked())[0]!;
    packages.push(await packageOf(rice, 500));
    return { id, packages };
  };

  test.each([[450, 950], [600, 1100], [1000, 1500]])("two packages have ticked two lines, and the first is %d g: %d g", async (grams, stock) => {
    const { id, packages } = await scanTwice(900);
    expect(Object.values(await booked())).toEqual([500, 500]);
    await correct(id, grams);
    expect(await gramsOf(home, rice)).toBe(stock);
    // Whatever comes next, the second package is that of the second line.
    await packageOf(rice, 50);
    expect(await gramsOf(home, rice)).toBeGreaterThanOrEqual(stock);
    await takeBack(packages[1]!);
    expect(Object.keys(await booked())).toEqual([id]);
  });

  test.each([[450, 950], [600, 1000], [1000, 1000], [1200, 1200]])("the second package has ticked nothing, and the line is %d g: %d g", async (grams, stock) => {
    const { id } = await scanTwice(400);
    expect(Object.values(await booked())).toEqual([500]);
    await correct(id, grams);
    expect(await gramsOf(home, rice)).toBe(stock);
  });

  test("two lines share one package, and one of them is less", async () => {
    await eat(rice, 300);
    await start();
    const first = await tick(rice, 300);
    await eat(rice, 500, day(2));
    const second = await tick(rice, 500);
    const shared = await packageOf(rice, 800);
    await correct(first, 200);
    expect(await booked()).toEqual({ [first]: 200, [second]: 500 });
    expect(await gramsOf(home, rice)).toBe(700);
    await takeBack(shared);
    expect(await booked()).toEqual({ [first]: 200, [second]: 500 });
  });

  test.each([[true, 400], [true, 100], [false, 400], [false, 100]])("two lines share more than they asked for (assumed: %s), and one of them is %d g", async (isAssumed, grams) => {
    await eat(rice, 300);
    await start();
    const first = await tick(rice, isAssumed ? undefined : 300);
    await eat(rice, 500, day(2));
    const second = await tick(rice, isAssumed ? undefined : 500);
    await packageOf(rice, 1000);
    const { [second]: other } = await booked();
    await correct(first, grams);
    expect(await booked()).toEqual({ [first]: grams, [second]: other });
    expect(await gramsOf(home, rice)).toBe(grams + other!);
  });

  test("a line keeps the unpacking that it belongs to, also if nothing is left of it", async () => {
    await eat(rice, 300);
    await start();
    const first = await tick(rice, 300);
    await eat(rice, 500, day(2));
    await tick(rice, 500);
    await packageOf(rice, 300);
    later(5 * 60);
    await packageOf(rice, 400);
    expect(await gramsOf(home, rice)).toBe(1200);
    await correct(first, 200);
    expect(await gramsOf(home, rice)).toBe(1100);
  });

  test("more never takes away what was looked at before the next package", async () => {
    await eat(rice, 400);
    await start();
    await packageOf(rice, 500);
    later();
    await recordChange(home, { reason: "check", foodId: rice, grams: 500 });
    await packageOf(rice, 500);
    const [id] = Object.keys(await booked());
    await correct(id!, 1000);
    expect(await gramsOf(home, rice)).toBe(1000);
  });

  test("less and then more counts the package that has ticked nothing, and never less than there was", async () => {
    const { id } = await scanTwice(400);
    await correct(id, 450);
    await correct(id, 900);
    expect(await gramsOf(home, rice)).toBe(950);
    await correct(id, 1000);
    expect(await gramsOf(home, rice)).toBe(1000);
  });
});

describe("a package that is taken back leaves the others where they are", () => {
  const lines = async () => Object.fromEntries((await itemsOn((await activeList(home))!.id)).flatMap(({ id, state, grams }) => (state === "needed" ? [] : [[id, grams]])));
  const twoLines = async () => {
    await eat(rice, 300);
    await start();
    const first = await tick(rice);
    const scanned = await packageOf(rice, 500);
    later(4 * 60);
    return { first, scanned };
  };

  test("also one that has ticked another line, once the first one was corrected", async () => {
    await eat(rice, 900);
    await start();
    const scanned = await packageOf(rice, 500);
    const [id] = Object.keys(await lines());
    later(5 * 60);
    await packageOf(rice, 500);
    await setItem(home, id!, "bought", { grams: 600, corrects: 500 });
    const before = await lines();
    expect(Object.values(before).toSorted()).toEqual([500, 600]);
    await takeBack(scanned);
    expect(await gramsOf(home, rice)).toBe(1100);
    expect(await lines()).toEqual(before);
    await expectRight(home);
  });

  test("also one that counts by itself", async () => {
    await eat(rice, 500);
    await start();
    const id = await tick(rice, 500);
    const packages = [await packageOf(rice, 500)];
    for (let i = 0; i < 2; i++) {
      later(5 * 60);
      packages.push(await packageOf(rice, 500));
    }
    expect(await gramsOf(home, rice)).toBe(1500);
    await takeBack(packages[0]!);
    expect(await gramsOf(home, rice)).toBe(1500);
    // The tick waits again, but only for what is scanned from now on.
    later(5 * 60);
    packages.push(await packageOf(rice, 500));
    expect(await gramsOf(home, rice)).toBe(1500);
    expect(await lines()).toEqual({ [id]: 500 });
    await takeBack(packages[1]!);
    expect(await gramsOf(home, rice)).toBe(1000);
    await expectRight(home);
  });

  test("also one that belongs to a later tick only", async () => {
    const { first, scanned } = await twoLines();
    await eat(rice, 900, day(2));
    const second = await tick(rice);
    later();
    await packageOf(rice, 700);
    expect(await lines()).toEqual({ [first]: 500, [second]: 700 });
    await takeBack(scanned);
    expect(await lines()).toEqual({ [first]: 300, [second]: 700 });
    expect(await gramsOf(home, rice)).toBe(1000);
    await expectRight(home);
  });

  test("also if it was not taken back itself, but a tick of the same unpacking that had nothing of it", async () => {
    await eat(rice, 300);
    await start();
    const first = await tick(rice, 300);
    await eat(rice, 500, day(2));
    const second = await tick(rice, 500);
    const scanned = await packageOf(rice, 300);
    await setItem(home, second, "needed");
    expect(await lines()).toEqual({ [first]: 300 });
    expect((await db.select().from(productScan).where(eq(productScan.opId, scanned)))[0]).toMatchObject({ takenBackAt: null });
  });

  test("but a tick that waits again takes what is scanned after that", async () => {
    const { first, scanned } = await twoLines();
    await takeBack(scanned);
    await packageOf(rice, 700);
    expect(await lines()).toEqual({ [first]: 700 });
    expect(await gramsOf(home, rice)).toBe(700);
  });

  test("and a correction takes nothing away from a tick that has waited again", async () => {
    const { first, scanned } = await twoLines();
    await eat(rice, 900, day(2));
    await packageOf(rice, 500);
    const second = Object.keys(await lines()).find((id) => id !== first)!;
    await takeBack(scanned);
    later(5 * 60);
    await packageOf(rice, 700);
    expect(await lines()).toEqual({ [first]: 700, [second]: 500 });
    for (const [corrects, grams] of [[500, 600], [600, 100]] as const) {
      later();
      expect(await setItem(home, second, "bought", { grams, corrects })).toBe("applied");
      expect(await lines()).toEqual({ [first]: 700, [second]: grams });
      expect(await gramsOf(home, rice)).toBe(700 + grams);
    }
    await expectRight(home);
  });
});

describe("the products of a household", () => {
  test("are listed by name", async () => {
    await link(home, { name: "Vollmilch", food: { id: milk }, grams: 1000 });
    const barcode = newCode();
    await link(home, { barcode, name: "basmati", food: { id: rice } });
    expect(await getProducts(home)).toEqual([
      { id: expect.any(String), version: 1, code: barcode, name: "basmati", grams: 500, food: { id: rice, name: "Reis" } },
      expect.objectContaining({ name: "Vollmilch", grams: 1000 }),
    ]);
  });

  test("can be corrected, for the packages from then on", async () => {
    const barcode = newCode();
    await link(home, { barcode, food: { id: rice } });
    const [{ id, version }] = (await getProducts(home)) as [Awaited<ReturnType<typeof getProducts>>[number]];
    await changeProduct(home, { id, version, name: "Milch 1 l", grams: 1000, foodId: milk });
    expect(await getProducts(home)).toMatchObject([{ version: 2, name: "Milch 1 l", grams: 1000, food: { id: milk } }]);
    expect(await gramsOf(home, rice)).toBe(500);
    expect(await scan(barcode)).toMatchObject({ product: { name: "Milch 1 l" }, food: { id: milk } });
    await expect(changeProduct(home, { id, version, name: "x", grams: 1, foodId: rice })).rejects.toThrow(ConflictError);
    await expect(changeProduct(home, { id, version: 2, name: "x", grams: 0, foodId: rice })).rejects.toMatchObject({ issues: [{ path: ["grams"] }] });
  });

  test("are nobody else's, who gets the same answers as for a code that nobody has", async () => {
    const barcode = newCode();
    const opId = crypto.randomUUID();
    await link(home, { opId, barcode, food: { id: rice } });
    const [{ id }] = (await getProducts(home)) as [Awaited<ReturnType<typeof getProducts>>[number]];
    expect(await getProducts(neighbours)).toEqual([]);
    expect(await scan(barcode, opId, neighbours)).toEqual({ result: "unknown", code: barcode });
    expect(lookup).toHaveBeenLastCalledWith(barcode, { household: neighbours.householdId, mayAsk: expect.any(Function) });
    const millet = await createFood(neighbours, { name: "Hirse", section: "vorrat", per100g: OATS.per100g });
    for (const productId of [id, crypto.randomUUID()]) {
      await expect(changeProduct(neighbours, { id: productId, version: 1, name: "x", grams: 1, foodId: millet })).rejects.toThrow(NotFoundError);
    }
    // Neither can they use a food of others, nor does the same request get in the way of anybody.
    await expect(link(neighbours, { barcode, food: { id: rice } })).rejects.toThrow(NotFoundError);
    await expect(changeProduct(home, { id, version: 1, name: "x", grams: 1, foodId: millet })).rejects.toThrow(NotFoundError);
    expect(await link(neighbours, { opId, barcode, food: { id: millet } })).toMatchObject({ result: "booked", scanId: opId });
    expect(await gramsOf(home, rice)).toBe(500);
  });
});

test("a package that no tick counts any more is never lost without a word", async () => {
  await eat(rice, 300);
  await start();
  const id = await tick(rice);
  await packageOf(rice, 500);
  const second = await packageOf(rice, 400);
  const before = await ledgerOf(home);
  // Nothing in the app does this.
  await db.update(shoppingItem).set({ settledAt: new Date(0) }).where(eq(shoppingItem.id, id));
  await expect(takeBack(second)).rejects.toThrow(/no longer/);
  expect(await ledgerOf(home)).toEqual(before);
});

test("the same request twice at once counts once, and both get the same answer", async () => {
  const [barcode, opId] = [await newProduct(home, rice, 500), crypto.randomUUID()];
  let both: Promise<unknown[]> = Promise.resolve([]);
  await db.transaction(async (tx) => {
    await changeList(home, async () => {
      both = Promise.all([1, 2].map(() => handleScan(home, { opId, barcode })));
      await untilBlocked();
    }, tx);
  });
  const [one, other] = await both;
  expect(one).toEqual(other);
  expect(await gramsOf(home, rice)).toBe(500);
});

test("the database refuses products and packages that cannot be", async () => {
  const barcode = await newProduct(home, rice, 500);
  const same = { householdId: home.householdId, code: barcode, name: "Reis", foodId: rice };
  await expect(db.insert(product).values(same)).rejects.toMatchObject({ constraint: "product_code" });
  for (const packageGrams of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    await expect(db.insert(product).values({ ...same, code: newCode(), packageGrams })).rejects.toMatchObject({ constraint: "product_grams" });
  }
  const opId = await packageOf(rice, 500);
  const [stored] = await db.select().from(productScan).where(eq(productScan.opId, opId));
  const { seq: _seq, ...row } = stored!;
  const other = { ...row, opId: crypto.randomUUID() };
  await expect(db.insert(productScan).values(row)).rejects.toMatchObject({ constraint: "product_scan_pk" });
  await expect(db.insert(productScan).values(other)).rejects.toMatchObject({ constraint: "product_scan_one_change" });
  const wrong = [
    ["product_scan_grams", { grams: 0 }],
    ["product_scan_effect", { effect: "gone" as never }],
    ["product_scan_taken_back", { takenBackAt: new Date() }],
  ] as const;
  for (const [constraint, values] of wrong) await expect(db.insert(productScan).values({ ...other, ...values })).rejects.toMatchObject({ constraint });
});
