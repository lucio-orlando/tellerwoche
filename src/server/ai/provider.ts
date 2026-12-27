import type { Dictionary } from "@/domain/translation";
import type { Quantity, Unit } from "@/domain/units";
import { env } from "@/env";
import type { Locale } from "@/i18n/locale";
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

/** Texts of one recipe. Its title tells what the others are about, even if it is not one of them. */
export type ToTranslate = { title: string; texts: string[]; languages: Locale[] };

/**
 * Each call is at most one request, which counts for the member. All of them throw an `AiLimitError` if nothing
 * may be asked at the moment, and an `AiUnavailableError` if there is no usable answer.
 */
export interface RecipeAi {
  /** Reads the plain text of a page. Null if it holds no recipe. */
  readRecipe(text: string): Promise<ReadRecipe | null>;
  /** Splits the lines of a recipe that is known already. Every line comes back, in the given order. */
  splitLines(lines: IngredientLine[]): Promise<SplitLine[]>;
  /**
   * Gives what came back for each language, as the AI has it: nobody has compared the numbers yet. A text without a
   * usable translation is left out. Use `inRequests` before, as only so much fits into one.
   */
  translate(wanted: ToTranslate): Promise<Partial<Record<Locale, Dictionary>>>;
}

/**
 * Null without an API key. The app then works without AI. `isCatchUp` is for the many requests that an
 * administrator has started with one tap: they do not count for the day, but always for the month.
 */
export function getAi(ctx: MemberCtx, { isCatchUp = false } = {}): RecipeAi | null {
  const apiKey = env.ANTHROPIC_API_KEY;
  return apiKey
    ? createClaude({ apiKey, model: env.AI_MODEL, reserve: (microUsd) => reserve(ctx, microUsd, { isCatchUp }) })
    : null;
}
