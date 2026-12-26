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
export function apportion(numerators: number[], denominator: number, points = WHOLE): number[] {
  const parts = numerators.map((numerator) => {
    const rest = (numerator * points) % denominator;
    return { floor: (numerator * points - rest) / denominator, rest };
  });
  const spare = points - sum(parts.map(({ floor }) => floor));
  const favoured = new Set([...parts].sort((a, b) => b.rest - a.rest).slice(0, spare));
  return parts.map((part) => part.floor + (favoured.has(part) ? 1 : 0));
}

/**
 * The shares that are as many servings as before when another amount is cooked. Together they can be more than
 * the whole dish, if that has become too small. Points are too coarse to go back and forth without a loss: one
 * serving of 5, 10, 7 and 5 again would end up as 2001 points. So what can be a hundredth of a serving is
 * taken for one. Every other share stays within some points, however often the amount changes.
 */
export function keepServings(shares: number[], from: number, to: number): number[] {
  if (sum(shares) === 0) return shares;
  // Points times hundredths of a serving are whole numbers: millionths of a serving.
  const [before, after] = [Math.round(from * 100), Math.round(to * 100)];
  const servings = shares.map((share) => asMeant(share * before, before));
  const together = asMeant(sum(shares) * before, before);
  return apportion(servings, sum(servings), Math.round(together / after));
}

/** `point` is what one basis point stands for, and thus how far off rounding can be. */
function asMeant(millionths: number, point: number): number {
  const hundredth = Math.round(millionths / WHOLE) * WHOLE;
  return hundredth > 0 && Math.abs(hundredth - millionths) <= point ? hundredth : millionths;
}

/** Points of a dish of so many servings, and the number of portions behind them. */
type Rounded = { points: number; portions: number; servings: number };

/**
 * Whether planned leftovers fit into what is left over now, but for rounding. The share of every planned
 * portion was rounded to a whole point of the dish as it was then, so it is off by less than one. What is left
 * over now is off by less than one as well if the whole dish was divided at once, or by up to half a point for
 * every portion at the table if each was rounded by itself.
 */
export function fitsRounded(planned: Rounded, leftOver: Rounded): boolean {
  const least = (planned.points - planned.portions) * Math.round(planned.servings * 100);
  const most = Math.min(leftOver.points + Math.max(1, leftOver.portions / 2), WHOLE) * Math.round(leftOver.servings * 100);
  return least < most;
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
