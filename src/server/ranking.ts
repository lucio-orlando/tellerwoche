import { CATEGORIES, type Category, isKnown, type Ranked, ranked } from "@/domain/strengths";
import type { MemberCtx } from "./ctx";
import { findRecipes, type RecipeView } from "./recipes";

// Which recipes of a household have the most or the least of something. Worked out while somebody waits, and stored nowhere.

export type Ranking = { places: Ranked<RecipeView>[]; /** Those without a value, whose `measures` say why. */ leftOut: RecipeView[] };

/** All recipes on offer, whatever somebody searches for, so that a place always means the same. */
export async function rankRecipes(ctx: MemberCtx, category: Category): Promise<Ranking> {
  const recipes = await findRecipes(ctx);
  return { places: ranked(recipes, category), leftOut: recipes.filter(({ measures }) => !isKnown(measures[category])) };
}

export type Place = { place: number; count: number };

/** For each category null if the recipe has no place there, or if there is nothing to compare: no other one, or only equal ones. */
export async function placesOf(ctx: MemberCtx, recipeId: string): Promise<Record<Category, Place | null>> {
  const recipes = await findRecipes(ctx);
  const placeIn = (category: Category): Place | null => {
    const all = ranked(recipes, category);
    const own = all.find(({ item }) => item.id === recipeId);
    return own && all.some(({ value }) => value !== own.value) ? { place: own.place, count: all.length } : null;
  };
  return Object.fromEntries(CATEGORIES.map((category) => [category, placeIn(category)])) as Record<Category, Place | null>;
}
