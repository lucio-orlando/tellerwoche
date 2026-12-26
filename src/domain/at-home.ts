import { sumGrams } from "./grams";
import { addUp, type Need, wantedItems } from "./needs";
import { hasNoValues, type Macros } from "./nutrition";
import type { ListedFood, PlannedLine } from "./planned";
import type { Stock } from "./stock";
import type { Portion } from "./units";

// What of a recipe is at home. What is missing is worked out as for the shopping list. Only doubt counts the
// other way round: the list buys rather too much, but somebody who looks for an idea may hope.

export type KitchenFood = ListedFood & { per100g: Macros; portions: Portion[] };
/** `left` is what nobody else needs. A food without an entry was never looked at. */
export type Kitchen = { foods: ReadonlyMap<string, KitchenFood>; left: ReadonlyMap<string, Stock> };
/** One ingredient, scaled to the servings to cook. */
export type RecipeLine = Pick<PlannedLine, "food" | "text" | "grams">;

export type AtHome = {
  /** The foods of which there is not enough, in the order of the recipe. */
  missing: string[];
  /** So many lines have no food or no weight, so nobody can say whether they are there. */
  unclear: number;
  /** Whether nothing that counts as there is doubtful. */
  isSure: boolean;
  /** Whether somebody has entered anything of it that is there. Otherwise all of it is only assumed. */
  isAnyKnown: boolean;
  isNearlyAll: boolean;
};

/** At least four of five ingredients. */
const NEARLY_ALL = { there: 4, of: 5 };
const NEVER_LOOKED: Stock = { grams: 0, state: null, confirmedAt: null, doubtful: true };

/** The stock without what other meals need of it. What they lack themselves is bought for them. */
export function leftAfter(stocks: ReadonlyMap<string, Stock>, needs: readonly Need[]): Map<string, Stock> {
  const needed = new Map(needs.map((need) => [need.food.id, need.needed]));
  return new Map(
    [...stocks].map(([id, stock]) => [id, { ...stock, grams: Math.max(0, sumGrams([stock.grams, -(needed.get(id) ?? 0)])) }]),
  );
}

export function atHomeOf(lines: readonly RecipeLine[], { foods, left }: Kitchen): AtHome {
  const needs = addUp(lines.map((line) => ({ ...line, mealId: "", date: "", slot: "abendessen" })));
  const stockOf = (id: string) => left.get(id) ?? NEVER_LOOKED;
  const wanted = wantedItems(
    { ...needs, lines: [] },
    new Map(needs.foods.map(({ food }) => [food.id, inGoodFaith(stockOf(food.id))])),
    new Map(needs.foods.map(({ food }) => [food.id, foods.get(food.id)?.portions ?? []])),
  );
  const missing = new Set(wanted.map(({ foodId }) => foodId));
  const there = needs.foods.filter(({ food }) => !missing.has(food.id));
  const toLookFor = there.map(({ food }) => food.id).filter((id) => !isTakenForGranted(foods.get(id)));
  const isAnyKnown = toLookFor.some((id) => stockOf(id).confirmedAt !== null);
  const unclear = needs.lines.length;
  return {
    missing: wanted.map(({ text }) => text),
    unclear,
    isSure: toLookFor.every((id) => !stockOf(id).doubtful),
    isAnyKnown,
    isNearlyAll: isAnyKnown && there.length * NEARLY_ALL.of >= (needs.foods.length + unclear) * NEARLY_ALL.there,
  };
}

/** Doubtful stock counts as there, and a simply tracked food as long as nobody has said that it is gone. */
const inGoodFaith = (stock: Stock): Stock => ({ ...stock, doubtful: false, state: stock.state === "out" ? "out" : "have" });

/** Spices, oil and water. Nobody looks before saying that they are there, and they alone make no meal. */
const isTakenForGranted = (food: KitchenFood | undefined): boolean =>
  food?.tracking === "simple" && (food.section === "gewuerze_oel" || hasNoValues(food.per100g));
