import { divideLeftover, type Split } from "@/domain/dividing";
import type { Slot } from "@/domain/meal";
import { leftoverAvailable, WHOLE } from "@/domain/portions";
import type { LeftoverChoice, RecipeChoice } from "@/server/meal-choices";
import type { FoodOption } from "../rezepte/food-option";
import { type KcalGoals, newTable, type Table } from "./table";
import type { Meal, MealOf, Person } from "./week-data";

// A meal while it is planned or changed. It is only stored when somebody presses the button.

export type When = { date: string; slot: Slot };
type RecipeFacts = Pick<RecipeChoice, "id" | "title" | "servings" | "kcalPerServing" | "missing">;
export type RecipePlan = { type: "recipe"; recipe: RecipeFacts; table: Table };
export type LeftoverPlan = {
  type: "leftover";
  source: Pick<LeftoverChoice, "mealId" | "title" | "date" | "kcalPerServing" | "servingsToCook" | "missing"> & { recipeId?: string };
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
  const usualGrams = String(portions.find(({ unit }) => unit === "stueck")?.grams ?? DEFAULT_GRAMS);
  return { type: "food", food: { id, title: name, kcalPer100g: per100g.kcal }, grams: { [viewerId]: usualGrams }, usualGrams };
}

export const planNote = (text: string, people: Person[]): NotePlan => ({ type: "note", text, eaters: membersOf(people) });

/** What is left over of a stored dish and still free, to plan it. */
export function leftoverChoiceOf({ id: mealId, eaters, leftoverShare, leftoverTaken, ...dish }: MealOf<"recipe">): LeftoverChoice {
  return { ...dish, mealId, shares: sharesOf(eaters), available: leftoverAvailable(leftoverShare, [leftoverTaken]) };
}

/** A stored meal, ready to be changed. */
export function planOf(meal: Meal): Plan {
  const { title, eaters, missing } = meal;
  if (meal.type === "note") return { type: "note", text: title, eaters: eaters.map(({ personId }) => personId) };
  if (meal.type === "food") {
    const grams = Object.fromEntries(eaters.map(({ personId, grams }) => [personId, String(grams)]));
    const usualGrams = Object.values(grams)[0] ?? String(DEFAULT_GRAMS);
    return { type: "food", food: { id: meal.foodId, title, kcalPer100g: meal.kcalPer100g }, grams, usualGrams };
  }
  const { recipeId, kcalPerServing } = meal;
  const shares = sharesOf(eaters);
  if (meal.type === "leftover") {
    const { source } = meal;
    const available = leftoverAvailable(source.leftoverShare, [source.leftoverTaken]) + sum(Object.values(shares));
    const { mealId, date, servingsToCook } = source;
    return leftoverPlan({ mealId, title, date, kcalPerServing, servingsToCook, missing, recipeId }, shares, available);
  }
  const { guests, guestShare, leftoverShare, servingsToCook: cooked, sharesByHand } = meal;
  const split = { shares, guestShare, leftoverShare };
  const table = { eaters: Object.keys(shares), guests, cooked };
  return {
    type: "recipe",
    recipe: { id: recipeId, title, servings: meal.recipeServings, kcalPerServing, missing },
    table: { ...table, byHand: sharesByHand ? split : null, reserved: meal.leftoverTaken, stored: sharesByHand ? undefined : { ...table, split } },
  };
}

function leftoverPlan(source: LeftoverPlan["source"], shares: Record<string, number>, available: number): LeftoverPlan {
  return { type: "leftover", source, split: { shares, guestShare: 0, leftoverShare: WHOLE - sum(Object.values(shares)) }, reserved: WHOLE - available };
}

/** What the server gets. It reads the grams itself, as it has to check them anyway. */
export function inputOf(plan: Plan, when: When, based: { id: string; version: number } | null) {
  const { date, slot } = when;
  return { ...based, date, slot, ...dishOf(plan) };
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

/** Hidden goals are undefined, which is not the same as having none. */
export const goalsOf = (people: Person[]): KcalGoals =>
  Object.fromEntries(people.map(({ id, goals }) => [id, goals ? goals.kcal : undefined]));

const sharesOf = (eaters: Meal["eaters"]) => Object.fromEntries(eaters.map(({ personId, share }) => [personId, share!]));
const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);
