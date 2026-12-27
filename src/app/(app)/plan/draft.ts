import { divideLeftover, leaveTable, type Split } from "@/domain/dividing";
import { MAX_GRAMS, type Slot } from "@/domain/meal";
import { leftoverAvailable, WHOLE } from "@/domain/portions";
import { tidyLines } from "@/domain/tidy-lines";
import { readGrams } from "@/forms/typed-number";
import type { LeftoverChoice, RecipeChoice } from "@/server/meal-choices";
import type { FoodOption } from "../rezepte/food-option";
import { type KcalGoals, newTable, type Table, toggleEater } from "./table";
import type { Meal, MealOf, Person } from "./week-data";

// A meal while it is planned or changed. It is only stored when somebody presses the button.

export type When = { date: string; slot: Slot };
type RecipeFacts = Pick<RecipeChoice, "id" | "title" | "titleLang" | "imageId" | "servings" | "kcalPerServing" | "missing" | "uncertain">;
export type RecipePlan = { type: "recipe"; recipe: RecipeFacts; table: Table };
export type LeftoverPlan = {
  type: "leftover";
  source: Pick<LeftoverChoice, "mealId" | "title" | "titleLang" | "imageId" | "date" | "kcalPerServing" | "servingsToCook" | "missing" | "uncertain"> & { recipeId?: string };
  /** `leftoverShare` is what is not planned here. */
  split: Split;
  /** So much of the dish has to stay out of it: it is eaten, or planned as another leftover. */
  reserved: number;
};
export type FoodPlan = {
  type: "food";
  food: { id: string; title: string; kcalPer100g: number };
  /** As typed, by the ID of the person. */
  grams: Record<string, string>;
  /** For whoever joins. */
  usualGrams: string;
};
export type NotePlan = { type: "note"; text: string; eaters: string[] };
export type Plan = RecipePlan | LeftoverPlan | FoodPlan | NotePlan;

const DEFAULT_GRAMS = 100;
const membersOf = (people: Person[]) => people.filter(({ isRemoved }) => !isRemoved).map(({ id }) => id);

/** Everybody eats, as most dinners go. */
export const planRecipe = (recipe: RecipeFacts, people: Person[], table = newTable(membersOf(people))): RecipePlan => ({
  type: "recipe", recipe, table,
});

/** Everybody gets as much again as of the dish, as far as it goes. */
export function planLeftover({ shares, available, ...source }: LeftoverChoice, people: Person[]): LeftoverPlan {
  const members = new Set(membersOf(people));
  const present = Object.fromEntries(Object.entries(shares).filter(([id]) => members.has(id)));
  return leftoverPlan(source, divideLeftover(present, available), available);
}

export function planFood({ id, name, per100g, portions }: FoodOption, viewerId: string): FoodPlan {
  const usualGrams = written(portions.find(({ unit }) => unit === "stueck")?.grams ?? DEFAULT_GRAMS);
  return { type: "food", food: { id, title: name, kcalPer100g: per100g.kcal }, grams: { [viewerId]: usualGrams }, usualGrams };
}

export const planNote = (text: string, people: Person[]): NotePlan => ({ type: "note", text, eaters: membersOf(people) });

/** What is left over of a stored dish and still free, to plan it. */
export function leftoverChoiceOf({ id: mealId, eaters, leftoverShare, leftoverTaken, leftoverServing, ...dish }: MealOf<"recipe">): LeftoverChoice {
  return { ...dish, ...leftoverServing, mealId, shares: sharesOf(eaters), available: leftoverAvailable(leftoverShare, [leftoverTaken]) };
}

/** A stored meal, ready to be changed. */
export function planOf(meal: Meal): Plan {
  const { title, titleLang, eaters, missing, uncertain } = meal;
  if (meal.type === "note") return { type: "note", text: title, eaters: eaters.map(({ personId }) => personId) };
  if (meal.type === "food") {
    const grams = Object.fromEntries(eaters.map(({ personId, grams }) => [personId, written(grams!)]));
    const usualGrams = Object.values(grams)[0] ?? String(DEFAULT_GRAMS);
    return { type: "food", food: { id: meal.foodId, title, kcalPer100g: meal.kcalPer100g }, grams, usualGrams };
  }
  const { recipeId, imageId, kcalPerServing } = meal;
  const shares = sharesOf(eaters);
  if (meal.type === "leftover") {
    const { source } = meal;
    const own = sum(Object.values(shares));
    const free = leftoverAvailable(source.leftoverShare, [source.leftoverTaken]);
    // One that was skipped takes nothing of the dish, and what it was can be planned for somebody else by now.
    const available = meal.status === "skipped" ? Math.max(free, own) : free + own;
    const { mealId, date, servingsToCook } = source;
    return leftoverPlan({ mealId, title, titleLang, imageId, date, kcalPerServing, servingsToCook, missing, uncertain, recipeId }, shares, available);
  }
  const { guests, guestShare, leftoverShare, servingsToCook: cooked, sharesByHand } = meal;
  const split = { shares, guestShare, leftoverShare };
  const table = { eaters: Object.keys(shares), guests, cooked };
  return {
    type: "recipe",
    recipe: { id: recipeId, title, titleLang, imageId, servings: meal.recipeServings, kcalPerServing, missing, uncertain },
    table: {
      ...table,
      byHand: sharesByHand ? split : null,
      planned: meal.leftoverTaken > 0 ? { share: meal.leftoverTaken, cooked } : undefined,
      stored: sharesByHand ? undefined : { ...table, split },
    },
  };
}

function leftoverPlan(source: LeftoverPlan["source"], shares: Record<string, number>, available: number): LeftoverPlan {
  return { type: "leftover", source, split: { shares, guestShare: 0, leftoverShare: WHOLE - sum(Object.values(shares)) }, reserved: WHOLE - available };
}

/**
 * What is certain about a stored meal, on the day where it is to be. A cooked one stays cooked, unless it moves
 * to a later day from today on: then it is only planned again. The server decides the same way.
 */
export function factsOf(chosen: Plan, meal: Meal | null, date: string, today: string): { plan: Plan; staysCooked: boolean; isPlannedAgain: boolean } {
  const isCooked = meal?.status === "cooked";
  const isPlannedAgain = isCooked && date > meal.date && date >= today;
  const staysCooked = isCooked && !isPlannedAgain;
  if (chosen.type !== "recipe" || meal?.type !== "recipe") return { plan: chosen, staysCooked, isPlannedAgain };
  const isEaten = meal.date < today && date < today;
  // Otherwise it is divided by the goals of today, which can have changed since.
  const keepsSplit = isEaten || staysCooked || meal.status === "planned";
  const before = planOf(meal) as RecipePlan;
  const table = {
    ...chosen.table, isEaten, inPot: staysCooked ? meal.servingsToCook : undefined, stored: keepsSplit ? before.table.stored : undefined,
  };
  return { plan: { ...chosen, table }, staysCooked, isPlannedAgain };
}

/** `kcal` is that of a serving, or of 100 g of a food. */
export type Figures = { kcal: number | null; missing: number; uncertain: number };

/** What the portions are reckoned with: the dish as it was eaten, or as it is now. */
export function shownFigures(plan: Plan, meal: Meal | null, { isAsEaten }: { isAsEaten: boolean }): Figures {
  const now = figuresNow(plan);
  return isAsEaten && meal?.asEaten ? { ...now, ...meal.asEaten } : now;
}

function figuresNow(plan: Plan): Figures {
  if (plan.type === "note") return { kcal: null, missing: 0, uncertain: 0 };
  if (plan.type === "food") return { kcal: plan.food.kcalPer100g, missing: 0, uncertain: 0 };
  const { kcalPerServing: kcal, missing, uncertain } = plan.type === "recipe" ? plan.recipe : plan.source;
  return { kcal, missing, uncertain };
}

/** The same plan without those who are not at the table any more. */
export function presentPlan(plan: Plan, isPresent: (personId: string) => boolean): Plan {
  const gone = eatersOf(plan).filter((id) => !isPresent(id));
  if (gone.length === 0) return plan;
  switch (plan.type) {
    case "recipe":
      return { ...plan, table: gone.reduce(toggleEater, plan.table) };
    case "leftover":
      return { ...plan, split: gone.reduce(leaveTable, plan.split) };
    case "food":
      return { ...plan, grams: Object.fromEntries(Object.entries(plan.grams).filter(([id]) => isPresent(id))) };
    case "note":
      return { ...plan, eaters: plan.eaters.filter(isPresent) };
  }
}

function eatersOf(plan: Plan): string[] {
  if (plan.type === "note") return plan.eaters;
  if (plan.type === "food") return Object.keys(plan.grams);
  return plan.type === "recipe" ? plan.table.eaters : Object.keys(plan.split.shares);
}

/** Exactly, for the field. Three digits after the point would be read back as thousands, so another one follows them. */
const written = (grams: number): string => String(grams).replace(/\.\d{3}$/, "$&0");

/** Null for everything that could not be saved either. */
export function possibleGrams(typed: string): number | null {
  const grams = readGrams(typed);
  return grams !== null && grams > 0 && grams <= MAX_GRAMS ? grams : null;
}

/** What a save replaces, or the ID for something new. */
export type SaveTarget = { id: string; version: number } | { newId: string; isAgain: boolean };

/** What the server gets. It reads the grams itself, as it has to check them anyway. */
export function inputOf(plan: Plan, when: When, target: SaveTarget) {
  const { date, slot } = when;
  return { ...target, date, slot, ...dishOf(plan) };
}

function dishOf(plan: Plan) {
  switch (plan.type) {
    case "recipe": {
      const { eaters, guests, cooked, byHand } = plan.table;
      return { type: plan.type, recipeId: plan.recipe.id, eaters, guests, servingsToCook: cooked, manualShares: byHand ?? undefined };
    }
    case "leftover":
      return { type: plan.type, sourceMealId: plan.source.mealId, shares: plan.split.shares };
    case "food":
      return { type: plan.type, foodId: plan.food.id, gramsByPerson: plan.grams };
    case "note":
      return { type: plan.type, text: plan.text, eaters: plan.eaters };
  }
}

/** Whether the same people eat the same of the same thing, on whatever day. */
export const isSamePlan = (a: Plan, b: Plan): boolean => inOrder(asRead(a)) === inOrder(asRead(b));

/** As the server reads what was typed: "80,5" is 80.5, and a space at the end of a note is nothing. */
function asRead(plan: Plan) {
  const dish = dishOf(plan);
  if (dish.type === "note") return { ...dish, text: tidyLines(dish.text).join(" ") };
  if (dish.type !== "food") return dish;
  return { ...dish, gramsByPerson: Object.fromEntries(Object.entries(dish.gramsByPerson).map(([id, typed]) => [id, readGrams(typed)])) };
}

/** Neither the order in which people were chosen matters, nor that of their shares. */
const inOrder = (dish: ReturnType<typeof asRead>) =>
  JSON.stringify(dish, (_key, value: unknown) => {
    if (Array.isArray(value)) return value.toSorted();
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)));
  });

/** Hidden goals are undefined, which is not the same as having none. */
export const goalsOf = (people: Person[]): KcalGoals =>
  Object.fromEntries(people.map(({ id, goals }) => [id, goals ? goals.kcal : undefined]));

const sharesOf = (eaters: Meal["eaters"]) => Object.fromEntries(eaters.map(({ personId, share }) => [personId, share!]));
const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);
