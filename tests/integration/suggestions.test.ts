import { eq } from "drizzle-orm";
import { PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { foodPortion } from "@/db/schema/foods";
import { household, person } from "@/db/schema/people";
import { recipe } from "@/db/schema/recipes";
import { addDays } from "@/domain/dates";
import type { Section } from "@/domain/food";
import type { MemberCtx } from "@/server/ctx";
import { createFood } from "@/server/foods";
import { saveMeal } from "@/server/plan";
import { archiveRecipe } from "@/server/recipes";
import { recordChange } from "@/server/stock";
import { type Occasion, recipesByStock, suggestFor } from "@/server/suggestions";
import { startDatabase } from "./auth-helpers";
import { grams, line, mark, newDish, newHousehold, newPerson, plan } from "./plan-helpers";
import { clock } from "./stock-helpers";

// A Wednesday, before lunch.
const TODAY = "2026-12-30";
const day = (offset: number) => addDays(TODAY, offset);

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let anna: string;
let foods: Record<"rice" | "lentils" | "spinach" | "leek" | "milk" | "salt", string>;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock(TODAY, "11:00");
  await db.delete(household);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  anna = home.personId;
  // 350 kcal in 100 g of each, so that a dish of 400 g has 1400.
  const add = (name: string, section: Section) => createFood(home, { name, section, per100g: { kcal: 350, protein: 10, fat: 5, carbs: 60 } });
  foods = {
    rice: await add("Reis", "vorrat"), lentils: await add("Linsen", "vorrat"), spinach: await add("Spinat, tiefgekühlt", "gemuese_fruechte"),
    leek: await add("Lauch", "gemuese_fruechte"), milk: await add("Milch", "milch_eier"), salt: await add("Salz", "gewuerze_oel"),
  };
  return () => void vi.useRealTimers();
});

const check = (foodId: string, is: number | "have" | "low" | "out") =>
  recordChange(home, { reason: "check", foodId, ...(typeof is === "number" ? { grams: is } : { state: is }) });
/** For one person: 100 g of each food. */
const dish = (title: string, ...ids: string[]) => newDish(home, ids.map((id) => grams(100, id)), { title, servings: 1 });
const goal = (personId: string, kcal: number | null, isVisible = true) =>
  db.update(person).set({ goalKcal: kcal, goalsVisible: isVisible }).where(eq(person.id, personId));
const DINNER: Occasion = { date: day(1), slot: "abendessen" };
const read = async (when: Occasion = DINNER, ctx = home) =>
  (await suggestFor(ctx, when)).map(({ recipe, reasons }) => [recipe.title, ...reasons.map(({ kind }) => kind)].join(": "));
const atHome = async (when: Occasion = DINNER) => {
  const [reason] = (await suggestFor(home, when)).flatMap(({ reasons }) => reasons);
  return reason?.kind === "atHome" ? reason.atHome : null;
};

describe("what is at home", () => {
  test("a recipe comes with everything that is needed to plan it, and its reason", async () => {
    const id = await dish("Reis mit Linsen", foods.rice, foods.lentils);
    await dish("Lauchreis", foods.rice, foods.leek);
    for (const food of [foods.rice, foods.lentils]) await check(food, 500);
    expect(await suggestFor(home, DINNER)).toEqual([
      {
        recipe: { id, title: "Reis mit Linsen", imageId: null, servings: 1, kcalPerServing: 700, missing: 0, uncertain: 0 },
        reasons: [{ kind: "atHome", atHome: { missing: [], unclear: 0, isSure: true, isAnyKnown: true, canBeKnown: true, isMainThere: true, isNearlyAll: true } }],
      },
    ]);
  });

  test("everybody gets a serving, as long as nobody has said who eats", async () => {
    await dish("Reis", foods.rice);
    await check(foods.rice, 200);
    expect(await read()).toEqual(["Reis: atHome"]);
    const beat = await newPerson(home, "Beat");
    expect(await read()).toEqual(["Reis: atHome"]);
    await newPerson(home, "Mia");
    expect(await read()).toEqual([]);
    const table = { eaters: [anna, beat], guests: 0, servingsToCook: 2 };
    expect(await read({ ...DINNER, table })).toEqual(["Reis: atHome"]);
    expect(await read({ ...DINNER, table: { ...table, guests: 1, servingsToCook: 3 } })).toEqual([]);
  });

  test("what other meals need until then is not there, and what later ones need still is", async () => {
    const other = await dish("Risotto", foods.rice);
    await dish("Reis", foods.rice);
    await check(foods.rice, 150);
    const later = await plan(home, { recipeId: other, date: day(5), eaters: [anna] });
    // Among equals, what is planned is liked more.
    expect(await read()).toEqual(["Risotto: atHome", "Reis: atHome"]);
    expect(await read({ ...DINNER, date: day(8) })).toEqual([]);
    // The meal that is changed itself takes nothing.
    expect(await read({ ...DINNER, date: day(5), insteadOf: later })).toEqual(["Reis: atHome"]);
    const soon = await plan(home, { recipeId: other, date: day(0), eaters: [anna] });
    expect(await read()).toEqual([]);
    await mark(home, soon, "skipped");
    expect(await read()).toEqual(["Risotto: atHome", "Reis: atHome"]);
  });

  test("a meal that is over has used its food, and needs it no more", async () => {
    const other = await dish("Risotto", foods.rice);
    await dish("Reis", foods.rice);
    await check(foods.rice, 200);
    await plan(home, { recipeId: other, date: TODAY, slot: "mittagessen", eaters: [anna] });
    expect(await read()).toEqual(["Reis: atHome"]);
    clock(TODAY, "15:00");
    expect(await read()).toEqual(["Reis: atHome"]);
    await check(foods.rice, 99);
    expect(await read()).toEqual([]);
  });

  test("what nobody has checked for long is only likely, and what is gone stays gone", async () => {
    await dish("Reis mit Milch", foods.rice, foods.milk);
    await check(foods.rice, 500);
    await check(foods.milk, "have");
    expect(await atHome()).toMatchObject({ isSure: true, missing: [] });
    clock(day(10), "11:00");
    const when = { ...DINNER, date: day(11) };
    expect(await atHome(when)).toMatchObject({ isSure: false, missing: [] });
    await check(foods.milk, "out");
    expect(await read(when)).toEqual([]);
    clock(day(100), "11:00");
    expect(await read({ ...DINNER, date: day(101) })).toEqual([]);
  });

  test("lines that nobody can weigh are unclear, and those to taste too as long as nobody has looked", async () => {
    const { rice, lentils, spinach, salt, leek } = foods;
    const known = [rice, lentils, spinach].map((id) => grams(100, id));
    const toTaste = { status: "to_taste" } as const;
    await newDish(home, [...known, line("Salz", { foodId: salt, ...toTaste }), line("Lauch nach Belieben", { foodId: leek, ...toTaste }), line("2 Beutel Zauberpulver", { status: "unresolved" })], { servings: 1 });
    for (const food of [rice, lentils, spinach]) await check(food, 500);
    // Rice, lentils, spinach and salt are there, of six.
    expect(await atHome()).toBeNull();
    await check(leek, 10);
    expect(await atHome()).toEqual({ missing: [], unclear: 1, isSure: true, isAnyKnown: true, canBeKnown: true, isMainThere: true, isNearlyAll: true });
    await check(leek, 0);
    expect(await recipesByStock(home).then(({ recipes }) => recipes)).toMatchObject([{ atHome: { missing: ["Lauch"], unclear: 1 } }]);
    await check(leek, 10);
    await check(salt, "out");
    expect(await atHome()).toBeNull();
  });

  test("without its main ingredient, a recipe is not suggested, and stands last in the list", async () => {
    const { rice, lentils, spinach, milk, leek } = foods;
    await newDish(home, [grams(400, leek), ...[rice, lentils, spinach, milk].map((id) => grams(50, id))], { title: "Lauchsuppe", servings: 1 });
    await newDish(home, [grams(50, leek), ...[rice, lentils].map((id) => grams(50, id)), line("Zauberpulver", { status: "unresolved" })], { title: "Reis mit Lauch", servings: 1 });
    for (const food of [rice, lentils, spinach]) await check(food, 500);
    await check(milk, "have");
    expect(await read()).toEqual([]);
    expect((await recipesByStock(home)).recipes.map(({ title, atHome }) => [title, ...atHome.missing])).toEqual([["Reis mit Lauch", "Lauch"], ["Lauchsuppe", "Lauch"]]);
    await check(leek, 400);
    expect(await read()).toEqual(["Lauchsuppe: atHome"]);
  });

  test("foods are named in short, as long as nobody can mix them up", async () => {
    const more = (name: string) => createFood(home, { name, section: "gemuese_fruechte", per100g: { kcal: 30, protein: 1, fat: 0, carbs: 5 } });
    const [red, yellow] = [await more("Peperoni, rot"), await more("Peperoni, gelb")];
    const { rice, lentils, spinach, milk } = foods;
    const known = [rice, lentils, milk].map((id) => grams(100, id));
    await newDish(home, [...known, grams(50, red), grams(50, spinach)], { title: "Rot", servings: 1 });
    for (const food of [rice, lentils, red]) await check(food, 500);
    expect((await atHome())?.missing).toEqual(["Spinat"]);
    await check(red, 0);
    await check(spinach, 500);
    expect((await atHome())?.missing).toEqual(["Peperoni"]);
    await newDish(home, [...known, grams(50, yellow), grams(50, spinach)], { title: "Gelb", servings: 1 });
    expect((await suggestFor(home, DINNER)).flatMap(({ reasons }) => reasons)).toMatchObject([
      { atHome: { missing: ["Peperoni, gelb"] } }, { atHome: { missing: ["Peperoni, rot"] } },
    ]);
  });

  test("decoration that nobody knows is not at home", async () => {
    const known = [foods.rice, foods.lentils, foods.spinach, foods.milk];
    await newDish(home, [...known.map((id) => grams(100, id)), line("Deko", { status: "to_taste" })], { servings: 1 });
    for (const food of known.slice(0, 3)) await check(food, 500);
    await check(foods.milk, "have");
    expect(await atHome()).toMatchObject({ missing: [], unclear: 1, isNearlyAll: true });
  });

  test("two leeks are enough for 2.1", async () => {
    await db.insert(foodPortion).values({ foodId: foods.leek, householdId: home.householdId, unit: "stueck", grams: 200 });
    await newDish(home, [grams(420, foods.leek)], { title: "Lauch", servings: 1 });
    await check(foods.leek, 400);
    expect(await read()).toEqual(["Lauch: atHome"]);
  });
});

describe("what fits the day", () => {
  /** Anna has 1400 kcal at lunch, and Beat too. */
  async function withLunch(...eaters: string[]) {
    const { rice, lentils } = foods;
    const lunch = await newDish(home, [grams(200, rice), grams(200, lentils)], { title: "Znacht vom Vortag", servings: 1 });
    await plan(home, { recipeId: lunch, date: day(1), slot: "mittagessen", eaters });
    await db.update(recipe).set({ archivedAt: new Date() }).where(eq(recipe.id, lunch));
    await dish("Leicht", foods.rice);
    await dish("Passend", foods.rice, foods.lentils);
  }

  test("a recipe that brings somebody close to their goals", async () => {
    await withLunch(anna);
    expect(await read()).toEqual([]);
    await goal(anna, 2100);
    expect(await suggestFor(home, DINNER)).toMatchObject([{ recipe: { title: "Passend" }, reasons: [{ kind: "day", personIds: [anna] }] }]);
    // Dinner is still to come.
    expect(await read({ ...DINNER, slot: "snack" })).toEqual([]);
  });

  test("a day without lunch cannot be judged, unless lunch is over", async () => {
    await goal(anna, 700);
    await dish("Passend", foods.rice, foods.lentils);
    expect(await read()).toEqual([]);
    expect(await read({ ...DINNER, date: TODAY })).toEqual([]);
    clock(TODAY, "15:00");
    expect(await read({ ...DINNER, date: TODAY })).toEqual(["Passend: day"]);
  });

  test("the meal that is changed does not count, and a note makes the day unknown", async () => {
    await withLunch(anna);
    await goal(anna, 2100);
    const old = await plan(home, { recipeId: await dish("Alt", foods.leek, foods.milk), date: day(1), eaters: [anna] });
    expect(await read()).toEqual([]);
    expect(await read({ ...DINNER, insteadOf: old })).toEqual(["Passend: day"]);
    await saveMeal(home, { type: "note", date: day(1), slot: "snack", text: "Kuchen bei Nina", eaters: [anna] });
    expect(await read({ ...DINNER, insteadOf: old })).toEqual([]);
  });

  test("portions that somebody has divided by hand count as they are", async () => {
    await withLunch(anna);
    await goal(anna, 2100);
    const table = { eaters: [anna], guests: 0, servingsToCook: 2 };
    expect(await read({ ...DINNER, table })).toEqual(["Passend: day"]);
    expect(await read({ ...DINNER, table: { ...table, shares: { [anna]: 10_000 } } })).toEqual(["Leicht: day"]);
  });

  test("with hidden goals at the table, the day is not judged, whatever they are", async () => {
    const beat = await newPerson(home, "Beat", null, false);
    await withLunch(anna, beat);
    await goal(anna, 2100);
    const alone = { ...DINNER, table: { eaters: [anna], guests: 0, servingsToCook: 1 } };
    const seen = JSON.stringify([await suggestFor(home, DINNER), await suggestFor(home, alone)]);
    // Whoever does not eat with them does not matter.
    expect(JSON.parse(seen)).toMatchObject([[], [{ recipe: { title: "Passend" }, reasons: [{ kind: "day", personIds: [anna] }] }]]);
    for (const kcal of [null, 900, 2100, 6000]) {
      await goal(beat, kcal, false);
      expect(JSON.stringify([await suggestFor(home, DINNER), await suggestFor(home, alone)])).toBe(seen);
    }
    // Beat sees their own as well as those of Anna, until Anna hides hers.
    await goal(beat, 2100, false);
    const asBeat = { ...home, personId: beat };
    expect(await suggestFor(asBeat, DINNER)).toMatchObject([{ reasons: [{ kind: "day", personIds: [anna, beat] }] }]);
    await goal(anna, 2100, false);
    expect(await suggestFor(asBeat, DINNER)).toEqual([]);
    // As soon as they are visible, they count.
    await goal(anna, 2100);
    await goal(beat, 2100);
    expect(await read()).toEqual(["Passend: day"]);
    await goal(beat, 6000);
    expect(await read()).toEqual([]);
  });
});

describe("which recipes are suggested", () => {
  test("not what is eaten within two days, also as a leftover", async () => {
    const id = await dish("Reis", foods.rice);
    await check(foods.rice, 5000);
    const planned = await plan(home, { recipeId: id, date: day(4), eaters: [anna], servingsToCook: 3 });
    const suggestedOn = async () => {
      const isSuggested = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8, 9].map(async (offset) => [offset, (await read({ ...DINNER, date: day(offset) })).length] as const));
      return isSuggested.flatMap(([offset, count]) => (count > 0 ? offset : []));
    };
    expect(await suggestedOn()).toEqual([1, 7, 8, 9]);
    await saveMeal(home, { type: "leftover", date: day(6), slot: "mittagessen", sourceMealId: planned, shares: { [anna]: 3000 } });
    expect(await suggestedOn()).toEqual([1, 9]);
    await mark(home, planned, "skipped", { removeLeftovers: true });
    expect(await suggestedOn()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test("what was not eaten for long goes first among equals", async () => {
    const [old, recent] = [await dish("Lange her", foods.rice), await dish("Kürzlich", foods.rice)];
    await dish("Nie", foods.rice);
    // Planned often and lately, so the list has it first.
    for (const offset of [-5, -9, -12]) await plan(home, { recipeId: recent, date: day(offset), eaters: [anna] });
    await plan(home, { recipeId: old, date: day(-40), eaters: [anna] });
    await check(foods.rice, 5000);
    expect(await read()).toEqual(["Lange her: atHome: longAgo", "Kürzlich: atHome", "Nie: atHome"]);
  });

  test("nothing for a meal that is over, without servings, archived, or of other people", async () => {
    await check(foods.rice, 5000);
    await newDish(home, [grams(100, foods.rice)], { title: "Ohne Portionen", servings: null });
    await archiveRecipe(home, await dish("Weg", foods.rice));
    expect(await read()).toEqual([]);
    await dish("Reis", foods.rice);
    expect(await read()).toEqual(["Reis: atHome"]);
    expect(await read(DINNER, neighbours)).toEqual([]);
    expect(await read({ ...DINNER, date: day(-1) })).toEqual([]);
    expect(await read({ date: TODAY, slot: "fruehstueck" })).toEqual([]);
    expect(await read({ date: TODAY, slot: "mittagessen" })).toEqual(["Reis: atHome"]);
  });

  test("a household without stock, goals or recipes gets none", async () => {
    expect(await read()).toEqual([]);
    await dish("Milchreis", foods.rice, foods.milk, foods.salt);
    await dish("Milch mit Salz", foods.milk, foods.salt);
    expect(await read()).toEqual([]);
    expect((await recipesByStock(home)).recipes).toEqual([]);
  });
});

describe("the recipes by what is at home", () => {
  test("the least that is missing comes first, for everybody in the household", async () => {
    const { rice, lentils, spinach, leek } = foods;
    await dish("Viel fehlt", spinach, leek, rice);
    await dish("Nichts da", leek);
    await dish("Alles da", rice, lentils);
    await dish("Lauch fehlt", leek, rice, lentils);
    await newDish(home, [grams(100, rice)], { title: "Ohne Portionen", servings: null });
    for (const food of [rice, lentils]) await check(food, 200);
    const names = async (search?: string) => (await recipesByStock(home, search)).recipes.map(({ title, atHome }) => [title, ...atHome.missing].join(": "));
    const all = ["Alles da", "Lauch fehlt: Lauch", "Viel fehlt: Spinat: Lauch"];
    expect(await names()).toEqual(all);
    await newPerson(home, "Beat");
    expect(await names()).toEqual(all);
    expect(await names("FEHLT")).toEqual(all.slice(1));
    await newPerson(home, "Mia");
    expect(await names()).toEqual([]);
  });

  test("dinner of today needs its food, and nothing of tomorrow does", async () => {
    const id = await dish("Reis", foods.rice);
    await check(foods.rice, 100);
    await plan(home, { recipeId: id, date: day(1), eaters: [anna] });
    expect((await recipesByStock(home)).recipes).toMatchObject([{ title: "Reis", hasIngredients: true, atHome: { missing: [] } }]);
    await plan(home, { recipeId: id, date: TODAY, eaters: [anna] });
    expect((await recipesByStock(home)).recipes).toEqual([]);
    clock(TODAY, "22:30");
    expect((await recipesByStock(home)).recipes).toEqual([]);
    await check(foods.rice, 100);
    expect((await recipesByStock(home)).recipes).toHaveLength(1);
  });

  test("says how many recipes it leaves out, and why", async () => {
    await dish("Reis", foods.rice);
    await dish("Lauch", foods.leek);
    await dish("Linsen", foods.lentils);
    await newDish(home, [grams(100, foods.rice)], { title: "Reis ohne Portionen", servings: null });
    await check(foods.rice, 500);
    await newDish(home, [], { title: "Ohne Zutaten", servings: 1 });
    await newDish(home, [line("Lauch", { foodId: foods.leek })], { title: "Ohne Gewicht", servings: 1 });
    const leftOut = async (search?: string) => (await recipesByStock(home, search)).leftOut;
    expect(await leftOut()).toEqual({ withoutServings: 1, withoutStock: 2, unclear: 2 });
    expect(await leftOut("reis")).toEqual({ withoutServings: 1, withoutStock: 0, unclear: 0 });
  });
});

test("the number of queries does not grow with recipes, foods and meals", async () => {
  const count = async (work: () => Promise<unknown>) => {
    const queries = vi.spyOn(PostgresJsPreparedQuery.prototype, "execute");
    try {
      await work();
      return queries.mock.calls.length;
    } finally {
      queries.mockRestore();
    }
  };
  const both = async () => [await count(() => suggestFor(home, DINNER)), await count(() => recipesByStock(home))];
  const add = async (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      const food = await createFood(home, { name: `Gemüse ${i}`, section: "gemuese_fruechte", per100g: { kcal: 30, protein: 1, fat: 0, carbs: 5 } });
      await check(food, 500);
      await plan(home, { recipeId: await dish(`Gericht ${i}`, food, foods.rice), date: day(i % 5), eaters: [anna] });
    }
  };
  await add(0, 1);
  const few = await both();
  await add(1, 25);
  expect(await both()).toEqual(few);
  // Generous: it is about a query for every recipe, not about one more.
  for (const queries of few) expect(queries).toBeLessThan(25);
});
