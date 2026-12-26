import type { Section, Tracking } from "./food";
import { sumGrams } from "./grams";
import type { Wanted } from "./shopping-merge";
import type { Stock } from "./stock";

/** A food as the household sees it, with its own name, section and tracking. */
export type ListedFood = { id: string; name: string; section: Section; tracking: Tracking };

/** One ingredient of a meal that is planned and not cooked yet, scaled to the servings to cook. */
export type PlannedLine = {
  mealId: string;
  date: string;
  food: ListedFood | null;
  /** The line as it stands in the recipe. */
  text: string;
  grams: number | null;
};

/** What the plan needs of one food, whatever is in stock. The amounts are 0 for simply tracked foods. */
export type Need = {
  food: ListedFood;
  /** For the meals before the range, which use the stock first. */
  neededBefore: number;
  neededInRange: number;
  /** The meals in the range that need it. None for a food that is only regular. */
  mealIds: string[];
};

/** `lines` are those in the range that cannot be added up, as they have no food or no weight. */
export type Needs = { foods: Need[]; lines: Wanted[] };

/**
 * What is needed for a range of days, both ends included. `planned` starts with today, so that the meals
 * before the range are known; days after it are ignored. `regular` are the foods bought again and again.
 */
export function needsOf(
  planned: readonly PlannedLine[],
  regular: readonly ListedFood[],
  { startDate, endDate }: { startDate: string; endDate: string },
): Needs {
  const before = planned.filter(({ date }) => date < startDate).filter(canBeCounted);
  const inRange = planned.filter(({ date }) => date >= startDate && date <= endDate);
  const counted = inRange.filter(canBeCounted);

  const foods = new Map([...counted.map(({ food }) => food), ...regular].map((food) => [food.id, food]));
  return {
    foods: [...foods.values()].map((food) => {
      const isOfFood = (line: CountedLine) => line.food.id === food.id;
      return {
        food,
        neededBefore: gramsOf(food, before.filter(isOfFood)),
        neededInRange: gramsOf(food, counted.filter(isOfFood)),
        mealIds: [...new Set(counted.filter(isOfFood).map(({ mealId }) => mealId))].sort(),
      };
    }),
    lines: inRange.filter((line) => !canBeCounted(line)).map(asWritten),
  };
}

type CountedLine = PlannedLine & { food: ListedFood };

const canBeCounted = (line: PlannedLine): line is CountedLine =>
  line.food !== null && (line.grams !== null || line.food.tracking === "simple");

const gramsOf = (food: ListedFood, lines: CountedLine[]) =>
  food.tracking === "simple" ? 0 : sumGrams(lines.map(({ grams }) => grams ?? 0));

const asWritten = ({ food, text, mealId }: PlannedLine): Wanted => ({
  foodId: null,
  text,
  grams: null,
  section: food?.section ?? "sonstiges",
  mealIds: [mealId],
});

/**
 * What is still missing for the range, never more than the range needs: what is missing for the meals
 * before it belongs to an earlier list. Doubtful stock counts as nothing, as having too much is better than
 * missing something.
 */
export function toBuy(i: { neededBefore: number; neededInRange: number; stock: number; doubtful: boolean }): number {
  const missing = sumGrams([i.neededBefore, i.neededInRange, i.doubtful ? 0 : -i.stock]);
  return Math.min(i.neededInRange, Math.max(0, missing));
}

/** What `mergeItems` puts on the list. A food without an entry in `stocks` counts as doubtful. */
export function wantedItems({ foods, lines }: Needs, stocks: ReadonlyMap<string, Stock>): Wanted[] {
  return [...foods.flatMap((need) => wantedFood(need, stocks.get(need.food.id)) ?? []), ...lines];
}

function wantedFood({ food, mealIds, ...needed }: Need, stock: Stock | undefined): Wanted | null {
  const wanted = { foodId: food.id, text: food.name, section: food.section, mealIds };
  const doubtful = stock?.doubtful ?? true;
  if (food.tracking === "simple") {
    const isGone = stock?.state === "low" || stock?.state === "out";
    // The quick check asks about regular foods, so doubt alone does not list them.
    return isGone || (doubtful && mealIds.length > 0) ? { ...wanted, grams: null } : null;
  }
  const grams = toBuy({ ...needed, stock: stock?.grams ?? 0, doubtful });
  return grams > 0 ? { ...wanted, grams } : null;
}
