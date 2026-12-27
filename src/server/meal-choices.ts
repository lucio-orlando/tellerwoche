import { and, between, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { recipe } from "@/db/schema/recipes";
import { addDays, todayInZurich } from "@/domain/dates";
import type { Slot } from "@/domain/meal";
import { isOver } from "@/domain/planned";
import { leftoverAvailable } from "@/domain/portions";
import type { Titled } from "@/domain/translation";
import type { MemberCtx } from "./ctx";
import { idInput } from "./ids";
import { dayWithin, type MealInput } from "./meal-input";
import { listEveryone } from "./people";
import { eatersOf } from "./plan";
import { loadMeals, type MealView, viewOf } from "./planned-meals";
import { getRecipes, listRecipes, type RecipeSummary, summaryOf } from "./recipes";

// What the week offers to somebody who plans a meal. Nothing here changes anything.

/** A recipe to plan, with what one serving has. Without servings it cannot be planned yet. */
export type RecipeChoice = Titled & {
  id: string;
  imageId: string | null;
  servings: number | null;
  kcalPerServing: number | null;
  missing: number;
  uncertain: number;
};

const MAX_RECIPES = 30;
/** After so many days, something that was planned or added counts half. */
const HALF_LIFE_DAYS = 30;

/** The recipes that the household is likely to want: planned often and lately, or new. */
export async function suggestRecipes(ctx: MemberCtx, search = ""): Promise<RecipeChoice[]> {
  const [recipes, liking] = await Promise.all([listRecipes(ctx, search), likingOf(ctx)]);
  return recipes
    .toSorted((a, b) => (liking.get(b.id) ?? 0) - (liking.get(a.id) ?? 0))
    .slice(0, MAX_RECIPES)
    .map(choiceOf);
}

export const choiceOf = ({ id, title, titleLang, imageId, servings, perServing, uncertain }: RecipeSummary): RecipeChoice => ({
  id, title, titleLang, imageId, servings, uncertain, kcalPerServing: perServing?.macros.kcal ?? null, missing: perServing?.missing ?? 0,
});

/** To be added counts as much as to be planned once. Days to come count like today. */
export async function likingOf(ctx: MemberCtx): Promise<Map<string, number>> {
  const today = todayInZurich();
  const weightOf = (date: unknown) => sql`power(0.5, greatest(${today}::date - ${date}, 0) / ${HALF_LIFE_DAYS}::float)`;
  const rows = await db
    .select({
      id: recipe.id,
      liking: sql<number>`${weightOf(sql`${recipe.createdAt}::date`)}
        + coalesce(sum(${weightOf(plannedMeal.date)}) filter (where ${plannedMeal.id} is not null), 0)`,
    })
    .from(recipe)
    .leftJoin(plannedMeal, eq(plannedMeal.recipeId, recipe.id))
    .where(eq(recipe.householdId, ctx.householdId))
    .groupBy(recipe.id);
  return new Map(rows.map(({ id, liking }) => [id, liking]));
}

/** Whether there is a recipe on offer at all. */
export async function hasRecipes(ctx: MemberCtx): Promise<boolean> {
  const isOnOffer = and(eq(recipe.householdId, ctx.householdId), isNull(recipe.archivedAt));
  return (await db.select({ id: recipe.id }).from(recipe).where(isOnOffer).limit(1)).length > 0;
}

/** A recipe that somebody plans from its own page, and for when. */
export type RecipeToPlan = { recipe: RecipeChoice; date: string; slot: Slot };

const LOOKS_AHEAD_DAYS = 14;

/**
 * For the first evening to come without a dinner, or the very next one if there is none. "notReady" if the recipe is
 * archived or has no servings, and null if it is not there.
 */
export async function recipeToPlan(ctx: MemberCtx, id: string): Promise<RecipeToPlan | "notReady" | null> {
  const [found] = (await getRecipes(ctx, [idInput.parse(id)])).values();
  if (!found) return null;
  if (found.isArchived || found.servings === null) return "notReady";
  const today = todayInZurich();
  const slot = "abendessen";
  const next = isOver({ date: today, slot }, new Date()) ? addDays(today, 1) : today;
  const evenings = Array.from({ length: LOOKS_AHEAD_DAYS }, (_, i) => addDays(next, i));
  const dinners = await db
    .select({ date: plannedMeal.date })
    .from(plannedMeal)
    .where(
      and(
        eq(plannedMeal.householdId, ctx.householdId), eq(plannedMeal.slot, slot), ne(plannedMeal.status, "skipped"),
        between(plannedMeal.date, next, evenings.at(-1)!),
      ),
    );
  const taken = new Set(dinners.map(({ date }) => date));
  return { recipe: choiceOf(summaryOf(found)), date: evenings.find((date) => !taken.has(date)) ?? next, slot };
}

/** What is left over of a dish and not planned yet. Shares are basis points of the whole dish. */
export type LeftoverChoice = Titled & {
  /** The dish. */
  mealId: string;
  date: string;
  imageId: string | null;
  kcalPerServing: number | null;
  servingsToCook: number;
  missing: number;
  uncertain: number;
  /** How much of the dish itself everybody gets, by their ID. */
  shares: Record<string, number>;
  available: number;
};

/** Nobody wants to be offered what was cooked longer ago. */
const KEEPS_DAYS = 7;

/** What can be eaten on a day, the latest dish first. */
export async function leftoversToPlan(ctx: MemberCtx, date: string): Promise<LeftoverChoice[]> {
  const day = dayWithin(366).parse(date);
  const isCooked = and(eq(plannedMeal.type, "recipe"), ne(plannedMeal.status, "skipped"));
  const dishes = await loadMeals(ctx, { from: addDays(day, -KEEPS_DAYS), to: day }, isCooked);
  return dishes
    .map(viewOf)
    .flatMap((dish) => {
      if (dish.type !== "recipe") return [];
      const available = leftoverAvailable(dish.leftoverShare, [dish.leftoverTaken]);
      if (available === 0) return [];
      const { id: mealId, date, title, titleLang, imageId, leftoverServing, servingsToCook, uncertain } = dish;
      const shares = Object.fromEntries(dish.eaters.map(({ personId, share }) => [personId, share!]));
      return [{ mealId, date, title, titleLang, imageId, ...leftoverServing, servingsToCook, uncertain, shares, available }];
    })
    .reverse();
}

/** A single meal, wherever it is planned. Nothing if it is gone. */
export async function findMeal(ctx: MemberCtx, id: string): Promise<MealView | undefined> {
  const [found] = await loadMeals(ctx, {}, eq(plannedMeal.id, idInput.parse(id)));
  return found && viewOf(found);
}

/** What a meal needs that is not there any more, after saving it ended in a `NotFoundError`. */
export async function whatIsGone(ctx: MemberCtx, meal: MealInput): Promise<"dishGone" | "eaterGone" | "notFound"> {
  if (meal.type === "leftover" && !(await findMeal(ctx, meal.sourceMealId))) return "dishGone";
  const members = new Set((await listEveryone(ctx)).filter(({ isRemoved }) => !isRemoved).map(({ id }) => id));
  return eatersOf(meal).every((id) => members.has(id)) ? "notFound" : "eaterGone";
}
