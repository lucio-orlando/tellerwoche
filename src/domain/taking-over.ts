import { addDays } from "./dates";
import { leaveTable, type Split } from "./dividing";
import type { MealStatus, Slot } from "./meal";
import { fitsRounded, suggestShares } from "./portions";

// Which meals of an earlier week can be planned again, and why the others cannot.

/** At once. More than five for every meal of a week. */
export const MAX_TAKEN = 150;

type Place = { date: string; slot: Slot; status: MealStatus };

/** A meal of the earlier week, with what matters for planning it again. Shares are basis points of the dish. */
export type EarlierMeal = Place & { id: string } & (
    | {
        type: "recipe";
        eaters: string[];
        isArchived: boolean;
        recipeServings: number | null;
        servingsToCook: number;
        guests: number;
        /** Null if the app has divided it, and will do so again. */
        byHand: Split | null;
      }
    | { type: "leftover"; dishId: string; shares: Record<string, number> }
    | { type: "food" | "note"; eaters: string[] }
  );

/**
 * Why a meal stays behind: its day is over, its recipe is archived or has no servings, nobody of those who ate
 * is left, its dish does not come along or is cooked later, or less is left over of that now.
 */
export type Obstacle = "past" | "archived" | "noServings" | "nobody" | "noDish" | "tooEarly" | "notEnough";

export type Offer = {
  id: string;
  /** Where it goes. */
  date: string;
  slot: Slot;
  obstacle: Obstacle | null;
  /** How many other meals are planned there already. */
  beside: number;
  /** It did not take place. */
  wasSkipped: boolean;
  /** Of a leftover: the dish that has to come along. */
  dishId: string | null;
};

type Situation = {
  /** From one Monday to the other. */
  days: number;
  today: string;
  /** Who is in the household now. */
  members: ReadonlySet<string>;
  /** The meals of the week that is being planned. */
  planned: readonly Place[];
};

/** In the order of the meals. */
export function offersOf(meals: readonly EarlierMeal[], { days, today, members, planned }: Situation): Offer[] {
  const taken = planned.filter(({ status }) => status !== "skipped").map(placeOf);
  const obstacles = new Map<string, Obstacle | null>();
  const dishes = new Map<string, LeftOver>();
  for (const meal of meals) {
    if (meal.type === "leftover") continue;
    const obstacle = addDays(meal.date, days) < today ? "past" : obstacleOf(meal, members);
    obstacles.set(meal.id, obstacle);
    if (meal.type === "recipe" && !obstacle) dishes.set(meal.id, leftOverOf(meal, members));
  }
  const leftovers = meals.filter((meal) => meal.type === "leftover");
  // A skipped one had given its share back, so somebody else can have eaten that.
  for (const meal of leftovers.toSorted((a, b) => Number(a.status === "skipped") - Number(b.status === "skipped"))) {
    obstacles.set(meal.id, addDays(meal.date, days) < today ? "past" : takeFrom(dishes.get(meal.dishId), meal.date, sharesAmong(meal.shares, members)));
  }
  return meals.map((meal) => {
    const place = { date: addDays(meal.date, days), slot: meal.slot };
    return {
      ...place,
      id: meal.id,
      obstacle: obstacles.get(meal.id)!,
      beside: taken.filter((other) => other === placeOf(place)).length,
      wasSkipped: meal.status === "skipped",
      dishId: meal.type === "leftover" ? meal.dishId : null,
    };
  });
}

const placeOf = ({ date, slot }: Pick<Place, "date" | "slot">) => `${date} ${slot}`;

function obstacleOf(meal: Exclude<EarlierMeal, { type: "leftover" }>, members: ReadonlySet<string>): Obstacle | null {
  if (meal.type === "recipe" && meal.isArchived) return "archived";
  if (meal.type === "recipe" && !meal.recipeServings) return "noServings";
  // Some meals are for guests only, or cooked ahead for nobody at the table.
  return meal.eaters.length > 0 && !meal.eaters.some((id) => members.has(id)) ? "nobody" : null;
}

/** What will be left over of a dish, and what of it is planned again. */
type LeftOver = {
  /** On which it is cooked. */
  date: string;
  points: number;
  /** However the points are rounded when it is divided. */
  leastPoints: number;
  portions: number;
  servings: number;
  taken: { points: number; portions: number };
};

function leftOverOf({ date, eaters, guests, servingsToCook, byHand }: Extract<EarlierMeal, { type: "recipe" }>, members: ReadonlySet<string>): LeftOver {
  const present = eaters.filter((id) => members.has(id));
  // What is left over does not depend on goals, but for a rounded point.
  const equal = () => suggestShares({ eaters: present.map((personId) => ({ personId, kcalGoal: null })), guests, servingsToCook });
  const { leftoverShare } = byHand ? splitAmong(byHand, members) : equal();
  const portions = present.length + Math.sign(guests);
  // Every portion can be off by half a point. What somebody has divided stays as it is.
  const leastPoints = byHand ? leftoverShare : leftoverShare - portions / 2;
  return { date, points: leftoverShare, leastPoints, portions, servings: servingsToCook, taken: { points: 0, portions: 0 } };
}

function takeFrom(dish: LeftOver | undefined, date: string, shares: Record<string, number>): Obstacle | null {
  const wanted = Object.values(shares);
  if (wanted.length === 0) return "nobody";
  if (!dish) return "noDish";
  // Somebody has moved the dish after this one had been skipped.
  if (date < dish.date) return "tooEarly";
  if (dish.leastPoints <= dish.taken.points) return "notEnough";
  const taken = { points: wanted.reduce((sum, share) => sum + share, dish.taken.points), portions: dish.taken.portions + wanted.length };
  if (!fitsRounded({ ...taken, servings: dish.servings }, dish)) return "notEnough";
  dish.taken = taken;
  return null;
}

/** Without those who have left the household. */
export const sharesAmong = (shares: Record<string, number>, members: ReadonlySet<string>): Record<string, number> =>
  Object.fromEntries(Object.entries(shares).filter(([id]) => members.has(id)));

/** The others keep what somebody has given them. What the rest would have eaten is left over. */
export const splitAmong = (split: Split, members: ReadonlySet<string>): Split =>
  Object.keys(split.shares).filter((id) => !members.has(id)).reduce(leaveTable, split);

/** Nothing is planned twice, or although it was skipped, unless somebody wants that. */
export const startsTicked = ({ obstacle, beside, wasSkipped }: Offer): boolean => !obstacle && beside === 0 && !wasSkipped;

/** What comes along of the meals that are ticked. A leftover does only together with its dish. */
export function chosenOf<T extends Offer>(offers: readonly T[], ticked: ReadonlySet<string>): T[] {
  const isFree = ({ id, obstacle }: Offer) => !obstacle && ticked.has(id);
  const free = new Set(offers.filter(isFree).map(({ id }) => id));
  return offers.filter(({ id, dishId }) => free.has(id) && (dishId === null || free.has(dishId)));
}
