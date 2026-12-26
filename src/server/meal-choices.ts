import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { recipe } from "@/db/schema/recipes";
import { addDays, todayInZurich } from "@/domain/dates";
import type { Split } from "@/domain/dividing";
import { keepLeftovers, type Slot, SLOTS } from "@/domain/meal";
import { leftoverAvailable, suggestShares } from "@/domain/portions";
import type { MemberCtx } from "./ctx";
import { NotFoundError } from "./errors";
import { idInput } from "./ids";
import { dayWithin, tableInput } from "./meal-input";
import { loadMeals, viewOf } from "./planned-meals";
import { listRecipes } from "./recipes";

// What the week offers to somebody who plans a meal. Nothing here changes anything.

/** A recipe to plan, with what one serving has. Without servings it cannot be planned yet. */
export type RecipeChoice = {
  id: string;
  title: string;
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
    .map(({ id, title, imageId, servings, perServing, uncertain }) => ({
      id, title, imageId, servings, uncertain, kcalPerServing: perServing?.macros.kcal ?? null, missing: perServing?.missing ?? 0,
    }));
}

/** To be added counts as much as to be planned once. Days to come count like today. */
async function likingOf(ctx: MemberCtx): Promise<Map<string, number>> {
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

/** What is left over of a dish and not planned yet. Shares are basis points of the whole dish. */
export type LeftoverChoice = {
  /** The dish. */
  mealId: string;
  date: string;
  title: string;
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
      const { id: mealId, date, title, imageId, kcalPerServing, servingsToCook, missing, uncertain } = dish;
      const shares = Object.fromEntries(dish.eaters.map(({ personId, share }) => [personId, share!]));
      return [{ mealId, date, title, imageId, kcalPerServing, servingsToCook, missing, uncertain, shares, available }];
    })
    .reverse();
}

export type Occasion = { date: string; slot: Slot };

/** When leftovers of these dishes are planned, by the ID of the dish. Dishes without any have no entry. */
export async function plannedLeftovers(ctx: MemberCtx, mealIds: string[]): Promise<Map<string, Occasion[]>> {
  if (mealIds.length === 0) return new Map();
  const rows = await db
    .select({ mealId: plannedMeal.sourceMealId, date: plannedMeal.date, slot: plannedMeal.slot })
    .from(plannedMeal)
    .where(and(eq(plannedMeal.householdId, ctx.householdId), inArray(plannedMeal.sourceMealId, mealIds)));
  rows.sort((a, b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  const byDish = Map.groupBy(rows, ({ mealId }) => mealId!);
  return new Map([...byDish].map(([id, leftovers]) => [id, leftovers.map(({ date, slot }) => ({ date, slot }))]));
}

/**
 * How `saveMeal` would divide a dish now, to show it beforehand. It tells no goals, but the split depends
 * on them, like that of every planned dish. `mealId` is a dish whose planned leftovers have to stay.
 */
export async function suggestSplit(ctx: MemberCtx, table: z.input<typeof splitInput>): Promise<Split> {
  const { eaters: ids, guests, servingsToCook, mealId } = splitInput.parse(table);
  const isAtTable = and(eq(person.householdId, ctx.householdId), inArray(person.id, ids), isNull(person.removedAt));
  const [eaters, taken] = await Promise.all([
    db.select({ personId: person.id, kcalGoal: person.goalKcal }).from(person).where(isAtTable),
    mealId ? takenOf(ctx, mealId) : 0,
  ]);
  if (eaters.length < ids.length) throw new NotFoundError();
  return keepLeftovers(suggestShares({ eaters, guests, servingsToCook }), taken);
}

const splitInput = tableInput.extend({ mealId: idInput.optional() });

/** How much of a dish is planned as leftovers. Nothing for a dish of others. */
async function takenOf(ctx: MemberCtx, dishId: string): Promise<number> {
  const [found] = await db
    .select({ taken: sql<number>`coalesce(sum(${mealShare.share}), 0)::int` })
    .from(mealShare)
    .innerJoin(plannedMeal, eq(plannedMeal.id, mealShare.mealId))
    .where(and(eq(plannedMeal.sourceMealId, dishId), eq(plannedMeal.householdId, ctx.householdId)));
  return found!.taken;
}
