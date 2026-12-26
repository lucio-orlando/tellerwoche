import { isNoticeable, sumGrams } from "./grams";
import { isOver, type ListedFood, type PlannedLine } from "./planned";
import { isEnough } from "./shop-amount";
import type { Wanted } from "./shopping-merge";
import { isGone, type Stock } from "./stock";
import type { Portion } from "./units";

/**
 * A food that is bought again and again. `usualGrams` is what the household buys at a time, and null for a
 * simply tracked food.
 */
export type RegularFood = ListedFood & { usualGrams: number | null };

/** What the household needs of one food, whatever is in stock. */
export type Need = {
  food: ListedFood;
  /**
   * For all planned meals together. 0 for a food that is only regular, and for a simply tracked one if a line
   * says no weight. What is known would then look like all that is needed.
   */
  needed: number;
  /** Null for a food that is not regular, or simply tracked. */
  usualGrams: number | null;
  /** The planned meals that need it. None for a food that is only regular. */
  mealIds: string[];
};

/** `lines` are those that cannot be added up, as they have no food or no weight. */
export type Needs = { foods: Need[]; lines: Wanted[] };

/** What is needed from now to the last day, for the planned meals that are not over yet. */
export function needsOf(
  planned: readonly PlannedLine[],
  regular: readonly RegularFood[],
  { endDate, now }: { endDate: string; now: Date },
): Needs {
  return addUp(planned.filter((line) => line.date <= endDate && !isOver(line, now)), regular);
}

/** What these lines need together, whenever they are planned. */
export function addUp(ahead: readonly PlannedLine[], regular: readonly RegularFood[] = []): Needs {
  const counted = ahead.filter(canBeCounted);
  const usual = new Map(regular.map(({ usualGrams, ...food }) => [food.id, { food, usualGrams }]));
  const foods = new Map([...counted, ...usual.values()].map(({ food }) => [food.id, food]));
  return {
    foods: [...foods.values()].map((food) => {
      const lines = counted.filter((line) => line.food.id === food.id);
      return {
        food,
        needed: lines.every(({ grams }) => grams !== null) ? sumGrams(lines.map(({ grams }) => grams!)) : 0,
        usualGrams: usual.get(food.id)?.usualGrams ?? null,
        mealIds: [...new Set(lines.map(({ mealId }) => mealId))].sort(),
      };
    }),
    lines: ahead.filter((line) => !canBeCounted(line)).map(asWritten),
  };
}

type CountedLine = PlannedLine & { food: ListedFood };

const canBeCounted = (line: PlannedLine): line is CountedLine =>
  line.food !== null && (line.grams !== null || line.food.tracking === "simple");

const asWritten = ({ food, text, mealId }: PlannedLine): Wanted => ({
  foodId: null,
  text,
  grams: null,
  plannedGrams: null,
  section: food?.section ?? "sonstiges",
  mealIds: [mealId],
});

/** What is missing. Doubtful stock counts as nothing, as having too much is better than missing something. */
export function toBuy({ needed, stock, doubtful }: { needed: number; stock: number; doubtful: boolean }): number {
  return Math.max(0, sumGrams([needed, doubtful ? 0 : -stock]));
}

const UNKNOWN: Stock = { grams: 0, state: null, confirmedAt: null, doubtful: true };

/**
 * What `mergeItems` puts on the list. A food without an entry in `stocks` counts as doubtful, and one without
 * `portions` as one that is not counted in pieces.
 */
export function wantedItems(
  { foods, lines }: Needs,
  stocks: ReadonlyMap<string, Stock>,
  portions: ReadonlyMap<string, readonly Portion[]>,
): Wanted[] {
  return [...foods.flatMap((need) => wantedFood(need, stocks.get(need.food.id), portions.get(need.food.id) ?? []) ?? []), ...lines];
}

function wantedFood({ food, needed, usualGrams, mealIds }: Need, stock: Stock | undefined, portions: readonly Portion[]): Wanted | null {
  const wanted = { foodId: food.id, text: food.name, section: food.section, mealIds };
  const { grams: there, state, doubtful, confirmedAt } = stock ?? UNKNOWN;
  if (food.tracking === "simple") {
    const isShort = state === "low" || state === "out";
    return isShort || (doubtful && mealIds.length > 0) ? { ...wanted, grams: null, plannedGrams: needed || null } : null;
  }
  const missing = toBuy({ needed, stock: there, doubtful });
  if (needed > 0 && (!isNoticeable(missing, needed) || isEnough({ missing, needed }, portions))) return null;
  // Also if more was used than there was. Doubt about an old rest lists nothing, the quick check asks.
  const isUsedUp = confirmedAt !== null && isGone({ grams: there, state });
  const grams = Math.max(missing, isUsedUp ? (usualGrams ?? 0) : 0);
  return grams > 0 ? { ...wanted, grams, plannedGrams: null } : null;
}
