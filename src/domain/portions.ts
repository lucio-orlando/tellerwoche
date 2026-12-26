import { scale, type Total } from "./nutrition";

/** Shares of a dish are whole basis points. */
export const WHOLE = 10_000;

type Eater = { personId: string; kcalGoal: number | null };
type Meal = { eaters: Eater[]; guests: number; servingsToCook: number };
/** `guestShare` is for all guests together. */
export type Portions<Shares> = { shares: Shares; guestShare: number; leftoverShare: number };

/**
 * `servingsToCook` has at most two decimals and goals are whole kcal. The arithmetic is then exact up to
 * goals of 20,000, 100 people and 1,000 servings: no product exceeds 2 * 10^15, below Number.MAX_SAFE_INTEGER.
 *
 * The people at the table together get one serving each, divided among them by calorie goals; what is cooked
 * beyond that is left over. With fewer servings than people, they share the whole dish.
 */
export function suggestShares({ eaters, guests, servingsToCook }: Meal): Portions<Record<string, number>> {
  const people = eaters.length + guests;
  if (people === 0) return { shares: {}, guestShare: 0, leftoverShare: WHOLE };

  // Sorted, so that ties never depend on the order of the input.
  const sorted = [...eaters].sort((a, b) => (a.personId < b.personId ? -1 : 1));
  if (new Set(sorted.map(({ personId }) => personId)).size < sorted.length) {
    throw new Error("A person can eat only once per meal");
  }

  const { weights, averageWeight } = weigh(sorted);
  const guestWeight = guests * averageWeight;
  // In hundredths of a serving, so that every number stays whole.
  const atTable = people * 100;
  const cooked = Math.max(Math.round(servingsToCook * 100), atTable);
  // The weights total `averageWeight * people`, so a weight stands for `weight / averageWeight` servings.
  const eaten = [...weights, guestWeight].map((weight) => weight * 100);
  const leftOver = (cooked - atTable) * averageWeight;
  // One denominator for all parts, so that equal remainders compare as equal.
  const parts = apportion([...eaten, leftOver], averageWeight * cooked);

  return {
    shares: Object.fromEntries(sorted.map(({ personId }, i) => [personId, parts[i]])),
    guestShare: parts[sorted.length],
    leftoverShare: parts[sorted.length + 1],
  };
}

/**
 * Goals times the number of known ones, so that their average, which stands in for a missing goal or 0,
 * stays whole: goals of 2600, 1900 and none weigh 5200, 3800 and 4500.
 */
function weigh(eaters: Eater[]): { weights: number[]; averageWeight: number } {
  const goals = eaters.map(({ kcalGoal }) => kcalGoal ?? 0);
  const known = goals.filter((goal) => goal > 0);
  const count = known.length || 1;
  const averageWeight = sum(known) || 1;
  return { weights: goals.map((goal) => (goal > 0 ? goal * count : averageWeight)), averageWeight };
}

/** Largest remainder: points lost by rounding down go to the largest fractions, the earlier part on a tie. */
export function apportion(numerators: number[], denominator: number): number[] {
  const parts = numerators.map((numerator) => {
    const rest = (numerator * WHOLE) % denominator;
    return { floor: (numerator * WHOLE - rest) / denominator, rest };
  });
  const spare = WHOLE - sum(parts.map(({ floor }) => floor));
  const favoured = new Set([...parts].sort((a, b) => b.rest - a.rest).slice(0, spare));
  return parts.map((part) => part.floor + (favoured.has(part) ? 1 : 0));
}

export function validateShares({ shares, guestShare, leftoverShare }: Portions<number[]>): boolean {
  const parts = [...shares, guestShare, leftoverShare];
  return parts.every((part) => Number.isInteger(part) && part >= 0) && sum(parts) === WHOLE;
}

/** `recipeTotal` is for `recipeServings`; the person eats their share of what is cooked. */
export function personTotal(recipeTotal: Total, recipeServings: number, servingsToCook: number, share: number): Total {
  return scale(recipeTotal, (servingsToCook * share) / (recipeServings * WHOLE));
}

/** In basis points of the cooked dish. */
export function leftoverAvailable(leftoverShare: number, taken: number[]): number {
  return Math.max(0, leftoverShare - sum(taken));
}

const sum = (numbers: number[]): number => numbers.reduce((total, n) => total + n, 0);
