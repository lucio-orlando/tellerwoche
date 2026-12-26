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
/** One ingredient, scaled to the servings to cook. Of what is added to taste, nobody knows how much is needed. */
export type RecipeLine = Pick<PlannedLine, "food" | "text" | "grams"> & { isToTaste?: boolean };

export type AtHome = {
  /** The foods of which there is not enough: first those with a weight, in the order of the recipe. */
  missing: string[];
  /** Of so many ingredients nobody can say whether they are there, mostly for lack of a food or a weight. */
  unclear: number;
  /** Whether nothing that counts as there is doubtful or nearly used up. */
  isSure: boolean;
  /** Whether somebody has entered anything of it that is there. Otherwise all of it is only assumed. */
  isAnyKnown: boolean;
  /** Whether that could change once somebody enters more. Without foods or weights, or with spices alone, it cannot. */
  canBeKnown: boolean;
  /** Whether nothing that is missing weighs more than all that is there. A pumpkin soup needs a pumpkin. */
  isMainThere: boolean;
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

type Found = { food: ListedFood; is: "there" | "missing" | "unclear" };

export function atHomeOf(lines: readonly RecipeLine[], kitchen: Kitchen): AtHome {
  const stockOf = (id: string) => kitchen.left.get(id) ?? NEVER_LOOKED;
  // Only here does it matter that nobody knows how much is needed. What has no food at all is unclear anyway.
  const isSomeEnough = ({ food, isToTaste }: RecipeLine) => isToTaste && food?.tracking === "amount";
  const { found: weighed, unreadable } = lookFor(lines.filter((line) => !isSomeEnough(line)), kitchen);
  const seen = new Set(weighed.map(({ food }) => food.id));
  const toTaste = new Map(lines.filter(isSomeEnough).flatMap(({ food }) => (food && !seen.has(food.id) ? [[food.id, food]] : [])));
  const found = [...weighed, ...[...toTaste.values()].map((food): Found => ({ food, is: someOf(stockOf(food.id)) }))];

  const foodsThat = (is: Found["is"]) => found.filter((one) => one.is === is).map(({ food }) => food);
  const [there, missing] = [foodsThat("there"), foodsThat("missing")];
  const unclear = unreadable + foodsThat("unclear").length;
  const weightOf = ({ id }: ListedFood) =>
    isAssumed(kitchen.foods.get(id)) ? 0 : sumGrams(lines.flatMap(({ food, grams }) => (food?.id === id && grams !== null ? grams : [])));
  const heaviest = (foods: ListedFood[]) => Math.max(0, ...foods.map(weightOf));
  const isMainThere = heaviest(there) >= heaviest(missing);
  const isAnyKnown = there.some(({ id }) => !isAssumed(kitchen.foods.get(id)) && stockOf(id).confirmedAt !== null);
  return {
    missing: missing.map(({ name }) => name),
    unclear,
    isSure: there.every(({ id }) => stockOf(id).state !== "low" && (isAssumed(kitchen.foods.get(id)) || !stockOf(id).doubtful)),
    isAnyKnown,
    canBeKnown: found.some(({ food }) => !isAssumed(kitchen.foods.get(food.id))),
    isMainThere,
    isNearlyAll: isAnyKnown && isMainThere && there.length * NEARLY_ALL.of >= (found.length + unreadable) * NEARLY_ALL.there,
  };
}

/** Compares what is needed with what is left, as the shopping list does. */
function lookFor(lines: readonly RecipeLine[], { foods, left }: Kitchen): { found: Found[]; unreadable: number } {
  const needs = addUp(lines.map(({ food, text, grams }) => ({ food, text, grams, mealId: "", date: "", slot: "abendessen" })));
  const wanted = wantedItems(
    { ...needs, lines: [] },
    new Map(needs.foods.map(({ food }) => [food.id, inGoodFaith(left.get(food.id) ?? NEVER_LOOKED)])),
    new Map(needs.foods.map(({ food }) => [food.id, foods.get(food.id)?.portions ?? []])),
  );
  const missing = new Set(wanted.map(({ foodId }) => foodId));
  return { found: needs.foods.map(({ food }) => ({ food, is: missing.has(food.id) ? "missing" : "there" })), unreadable: needs.lines.length };
}

/** Whether there is some of a food at all. It is only gone if somebody has looked, and not long ago. */
const someOf = ({ grams, confirmedAt, doubtful }: Stock): Found["is"] =>
  grams > 0 ? "there" : confirmedAt !== null && !doubtful ? "missing" : "unclear";

/** Doubtful stock counts as there, and a simply tracked food as long as nobody has said that it is gone. */
const inGoodFaith = (stock: Stock): Stock => ({ ...stock, doubtful: false, state: stock.state === "out" ? "out" : "have" });

/** Spices, oil and water. Nobody looks before saying that they are there, and they alone make no meal. */
const isAssumed = (food: KitchenFood | undefined): boolean =>
  food?.tracking === "simple" && (food.section === "gewuerze_oel" || hasNoValues(food.per100g));

/**
 * "Rahm (Durchschnitt)" is how the source of the values calls it, and nobody else does. A name stays whole if
 * another one of these would be shortened to the same.
 */
export function inShort(names: Iterable<string>): (name: string) => string {
  const shorten = (name: string) => name.split(/,| \(/)[0]!;
  const meant = new Map<string, Set<string>>();
  for (const name of names) meant.set(shorten(name), (meant.get(shorten(name)) ?? new Set()).add(name));
  return (name) => ((meant.get(shorten(name))?.size ?? 0) > 1 ? name : shorten(name));
}
