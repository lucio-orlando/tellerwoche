import { unsplit } from "@/server/ai/answers";
import type { IngredientLine, RecipeAi, SplitLine } from "@/server/ai/provider";
import type { RawRecipe } from "@/server/import/json-ld";

type Answers = {
  /** What every text is read as. Without it, no text holds a recipe. */
  recipe?: RawRecipe;
  isCut?: boolean;
  /** The parts of lines by their wording. All others stay unsplit. */
  lines?: Record<string, Omit<SplitLine, "index">>;
  /** Thrown instead of any answer. */
  error?: Error;
};

/** Stands in for the AI, without key, cost or network. */
export function fakeAi({ recipe, isCut = false, lines = {}, error }: Answers = {}): RecipeAi {
  const split = ({ index, text }: IngredientLine): SplitLine => ({ ...unsplit(index), ...lines[text] });
  return {
    async readRecipe() {
      if (error) throw error;
      if (!recipe) return null;
      return { recipe, lines: recipe.ingredientLines.map((text, index) => split({ index, text })), isCut };
    },
    async splitLines(asked) {
      if (error) throw error;
      return asked.map(split);
    },
  };
}
