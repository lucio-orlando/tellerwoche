import type { Quantity, Unit } from "@/domain/units";
import { env } from "@/env";
import type { MemberCtx } from "../ctx";
import type { RawRecipe } from "../import/json-ld";
import { createClaude } from "./claude";
import { reserve } from "./usage";

/** The number of a line in its recipe, which stays the same when other lines are left out. */
export type IngredientLine = { index: number; text: string };

/**
 * The parts of an ingredient line. They are suggestions: a person checks them. A "food" without a name
 * could not be split, and is sorted by hand.
 */
export type SplitLine = {
  index: number;
  quantity: Quantity;
  unit: Unit | null;
  foodName: string | null;
  note: string | null;
  kind: "food" | "to_taste" | "not_food";
};

/** A recipe with the parts of all its lines, in the same order. */
export type ReadRecipe = {
  recipe: RawRecipe;
  lines: SplitLine[];
  /** Whether the text was too long to be read to its end, so that ingredients or steps may be missing. */
  isCut: boolean;
};

/**
 * Each call is at most one request, which counts for the member. Both throw an `AiLimitError` if nothing
 * may be asked at the moment, and an `AiUnavailableError` if there is no usable answer.
 */
export interface RecipeAi {
  /** Reads the plain text of a page. Null if it holds no recipe. */
  readRecipe(text: string): Promise<ReadRecipe | null>;
  /** Splits the lines of a recipe that is known already. Every line comes back, in the given order. */
  splitLines(lines: IngredientLine[]): Promise<SplitLine[]>;
}

/** Null without an API key. The app then works without AI. */
export function getAi(ctx: MemberCtx): RecipeAi | null {
  const apiKey = env.ANTHROPIC_API_KEY;
  return apiKey
    ? createClaude({ apiKey, model: env.AI_MODEL, reserve: (microUsd) => reserve(ctx, microUsd) })
    : null;
}
