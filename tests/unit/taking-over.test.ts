import { describe, expect, test } from "vitest";
import { addDays } from "@/domain/dates";
import type { MealStatus, Slot } from "@/domain/meal";
import { chosenOf, type EarlierMeal, offersOf, startsTicked } from "@/domain/taking-over";

const BEFORE = "2026-12-21";
const MONDAY = "2026-12-28";
const [ANNA, BEAT, MIA] = ["anna", "beat", "mia"];

type Place = { weekday?: number; slot?: Slot; status?: MealStatus };
const at = (id: string, { weekday = 0, slot = "abendessen", status = "planned" }: Place) => ({ id, date: addDays(BEFORE, weekday), slot, status });
type Dish = Extract<EarlierMeal, { type: "recipe" }>;
const dish = (id: string, more: Place & Partial<Omit<Dish, "id" | "type">> = {}): EarlierMeal => ({
  type: "recipe", eaters: [ANNA, BEAT], isArchived: false, recipeServings: 4, servingsToCook: 4, guests: 0, byHand: null, ...more, ...at(id, more),
});
const rest = (id: string, dishId: string, shares: Record<string, number>, place: Place = {}): EarlierMeal => ({
  type: "leftover", dishId, shares, ...at(id, { weekday: 1, slot: "mittagessen", ...place }),
});
const note = (id: string, eaters: string[], place: Place = {}): EarlierMeal => ({ type: "note", eaters, ...at(id, place) });

type Situation = Partial<Parameters<typeof offersOf>[1]>;
const offers = (meals: EarlierMeal[], more: Situation = {}) =>
  offersOf(meals, { days: 7, today: MONDAY, members: new Set([ANNA, BEAT]), planned: [], ...more });
const obstacles = (meals: EarlierMeal[], more: Situation = {}) =>
  Object.fromEntries(offers(meals, more).map(({ id, obstacle }) => [id, obstacle]));

describe("where a meal goes", () => {
  test("Monday goes to Monday, however many weeks lie between", () => {
    expect(offers([dish("a", { weekday: 0 }), dish("b", { weekday: 6 })]).map(({ date }) => date)).toEqual([MONDAY, "2027-01-03"]);
    expect(offers([dish("a", { weekday: 2 })], { days: 21 })[0]!.date).toBe("2027-01-13");
  });

  test("not to a day that is over, but still to today", () => {
    const meals = [dish("tuesday", { weekday: 1 }), dish("wednesday", { weekday: 2 }), dish("thursday", { weekday: 3 })];
    expect(obstacles(meals, { today: "2026-12-30" })).toEqual({ tuesday: "past", wednesday: null, thursday: null });
  });

  test("a place counts as planned by day and slot, unless what is there was skipped", () => {
    const planned = [
      { date: MONDAY, slot: "abendessen", status: "planned" },
      { date: addDays(MONDAY, 1), slot: "abendessen", status: "skipped" },
      { date: addDays(MONDAY, 2), slot: "abendessen", status: "cooked" },
    ] as const;
    const meals = [dish("a"), dish("b", { slot: "mittagessen" }), dish("c", { weekday: 1 }), dish("d", { weekday: 2 })];
    expect(offers(meals, { planned }).map(({ beside }) => beside)).toEqual([1, 0, 0, 1]);
  });

  test("everything that is planned in a place counts", () => {
    const planned = Array.from({ length: 3 }, () => ({ date: MONDAY, slot: "abendessen", status: "planned" }) as const);
    expect(offers([dish("a"), dish("b", { weekday: 1 })], { planned }).map(({ beside }) => beside)).toEqual([3, 0]);
  });

  test("two meals that were in the same place do not stand in each other's way", () => {
    expect(offers([dish("a"), note("b", [ANNA])]).map(({ beside }) => beside)).toEqual([0, 0]);
  });
});

describe("what cannot come along", () => {
  test("a recipe that is archived, or that has lost its servings", () => {
    expect(obstacles([dish("a", { isArchived: true }), dish("b", { recipeServings: null })])).toEqual({ a: "archived", b: "noServings" });
  });

  test("a meal of which nobody is left, whoever else was invited", () => {
    const meals = [dish("a", { eaters: [MIA] }), dish("b", { eaters: [MIA], guests: 2 }), dish("c", { eaters: [MIA, ANNA] }), note("d", [MIA])];
    expect(obstacles(meals)).toEqual({ a: "nobody", b: "nobody", c: null, d: "nobody" });
  });

  test("but one that was for guests only, for the freezer or for nobody in particular can", () => {
    expect(obstacles([dish("a", { eaters: [], guests: 3 }), dish("b", { eaters: [] }), note("c", [])])).toEqual({ a: null, b: null, c: null });
  });
});

describe("a leftover", () => {
  const cooked = dish("dish", { servingsToCook: 4 });

  test("comes along with its dish", () => {
    expect(obstacles([cooked, rest("rest", "dish", { [ANNA]: 2500, [BEAT]: 2500 })])).toEqual({ dish: null, rest: null });
  });

  test("stays behind if its dish was in another week, is archived or would be on a day that is over", () => {
    const left = rest("rest", "dish", { [ANNA]: 2500 });
    expect(obstacles([left])).toEqual({ rest: "noDish" });
    expect(obstacles([dish("dish", { isArchived: true }), left])).toMatchObject({ rest: "noDish" });
    expect(obstacles([cooked, left], { today: addDays(MONDAY, 1) })).toEqual({ dish: "past", rest: "noDish" });
  });

  test("stays behind if nobody is left who ate it", () => {
    expect(obstacles([cooked, rest("rest", "dish", { [MIA]: 2500 })])).toEqual({ dish: null, rest: "nobody" });
  });

  test("still fits if only rounding is missing", () => {
    const three = dish("dish", { servingsToCook: 3 });
    expect(obstacles([three, rest("rest", "dish", { [ANNA]: 3334 })])).toMatchObject({ rest: null });
  });

  test("stays behind if less is left over now, and the first ones come before the later", () => {
    // Somebody sat down when the pot was full already, so everybody got less than the app would divide now.
    const crowded = dish("dish", { eaters: [ANNA, BEAT], guests: 1 });
    const meals = [crowded, rest("first", "dish", { [ANNA]: 2500 }), rest("second", "dish", { [BEAT]: 2500 }, { weekday: 2 })];
    expect(obstacles(meals)).toEqual({ dish: null, first: null, second: "notEnough" });
  });

  test("stays behind if its dish was moved to a later day, after it had been skipped", () => {
    const early = (weekday: number) => [
      dish("dish", { weekday: 3 }), rest("early", "dish", { [ANNA]: 5000 }, { weekday, status: "skipped" }), rest("late", "dish", { [ANNA]: 2500 }, { weekday: 4 }),
    ];
    expect(obstacles(early(2))).toEqual({ dish: null, early: "tooEarly", late: null });
    // On the day itself, some of it can be eaten at another meal, whichever comes first.
    expect(obstacles(early(3).slice(0, 2))).toEqual({ dish: null, early: null });
  });

  test("stays behind if rounding could leave nothing of it", () => {
    const cooked = (byHand: Extract<EarlierMeal, { type: "recipe" }>["byHand"]) => [
      dish("dish", { servingsToCook: 2, byHand }), rest("rest", "dish", { [ANNA]: 1 }),
    ];
    expect(obstacles(cooked(null))).toEqual({ dish: null, rest: "notEnough" });
    // Divided by hand, nothing is rounded again.
    expect(obstacles(cooked({ shares: { [ANNA]: 5000, [BEAT]: 4999 }, guestShare: 0, leftoverShare: 1 }))).toEqual({ dish: null, rest: null });
  });

  test("that was skipped had given its share back, so the others come first", () => {
    const meals = [
      dish("dish", { servingsToCook: 3 }),
      rest("skipped", "dish", { [ANNA]: 3333 }, { status: "skipped" }),
      rest("eaten", "dish", { [BEAT]: 3333 }, { weekday: 2 }),
    ];
    expect(obstacles(meals)).toEqual({ dish: null, skipped: "notEnough", eaten: null });
  });

  test("has room if somebody who is gone had a part of a dish that was divided by hand", () => {
    const byHand = { shares: { [ANNA]: 5000, [MIA]: 3000 }, guestShare: 0, leftoverShare: 2000 };
    const meals = [dish("dish", { eaters: [ANNA, MIA], byHand }), rest("rest", "dish", { [ANNA]: 5000 })];
    expect(obstacles(meals)).toMatchObject({ rest: null });
    expect(obstacles(meals, { members: new Set([ANNA, MIA]) })).toMatchObject({ rest: "notEnough" });
  });
});

describe("what is chosen", () => {
  test("starts with everything that has its place for itself and took place", () => {
    const planned = [{ date: MONDAY, slot: "abendessen", status: "planned" }] as const;
    const meals = [dish("beside"), dish("free", { weekday: 1 }), dish("skipped", { weekday: 2, status: "skipped" }), dish("gone", { weekday: 3, isArchived: true })];
    expect(offers(meals, { planned }).filter(startsTicked).map(({ id }) => id)).toEqual(["free"]);
  });

  test("never has a leftover without its dish, nor anything that cannot come along", () => {
    const all = offers([dish("dish"), rest("rest", "dish", { [ANNA]: 2500 }), dish("archived", { isArchived: true })]);
    const chosen = (...ids: string[]) => chosenOf(all, new Set(ids)).map(({ id }) => id);
    expect(chosen("dish", "rest", "archived")).toEqual(["dish", "rest"]);
    expect(chosen("rest")).toEqual([]);
    expect(chosen("dish")).toEqual(["dish"]);
  });
});
