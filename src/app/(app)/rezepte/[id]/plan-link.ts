import type { RecipeView } from "@/server/recipes";

/** Without servings nobody knows how much to cook, and an archived recipe is not on offer. */
export const canBePlanned = ({ servings, isArchived }: Pick<RecipeView, "servings" | "isArchived">) => servings !== null && !isArchived;

/** The week, which opens the sheet for this recipe. */
export const planHref = (recipeId: string) => `/?planen=${recipeId}`;
