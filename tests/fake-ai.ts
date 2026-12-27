import { unsplit } from "@/server/ai/answers";
import type { IngredientLine, RecipeAi, SplitLine, ToTranslate } from "@/server/ai/provider";
import type { Locale } from "@/i18n/locale";
import type { RawRecipe } from "@/server/import/json-ld";

type Answers = {
  /** What every text is read as. Without it, no text holds a recipe. */
  recipe?: RawRecipe;
  isCut?: boolean;
  /** The parts of lines by their wording. All others stay unsplit. */
  lines?: Record<string, Omit<SplitLine, "index">>;
  /** What a text becomes in a language. Without it, "2 Eier" becomes "2 Eier (en)". Undefined leaves it out. */
  translate?: (text: string, language: Locale) => string | undefined;
  /** Gets every question for a translation. */
  onTranslate?: (wanted: ToTranslate) => void | Promise<void>;
  /** Thrown instead of any answer. */
  error?: Error;
};

/** Stands in for the AI, without key, cost or network. */
export function fakeAi({ recipe, isCut = false, lines = {}, translate = (text, language) => `${text} (${language})`, onTranslate, error }: Answers = {}): RecipeAi {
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
    async translate(wanted) {
      await onTranslate?.(wanted);
      if (error) throw error;
      const { texts, languages } = wanted;
      const pairsIn = (language: Locale) => texts.map((text) => [text, translate(text, language)] as const).filter(([, translated]) => translated);
      return Object.fromEntries(languages.map((language) => [language, Object.fromEntries(pairsIn(language))]));
    },
  };
}
