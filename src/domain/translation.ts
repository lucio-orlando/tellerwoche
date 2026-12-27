import { type Lang, langOf, type Locale } from "@/i18n/locale";
import { languageOfTexts } from "./recipe-language";

// A recipe keeps its own texts for good. Beside them, there can be one dictionary for each other language of the
// household: what AI makes of each text. So whatever somebody changes in a recipe is missing there, and nothing else.

/** The translation of each text. One that stands for itself stays as it is, and nobody asks for it again. */
export type Dictionary = Record<string, string>;

export type RecipeTexts = { title: string; steps: string[]; lines: string[] };

export const textsOf = ({ title, lines, steps }: RecipeTexts): string[] => [...new Set([title, ...lines, ...steps])];

/** Never `texts[text]`: a text can be "constructor". */
const isIn = (texts: Dictionary, text: string) => Object.hasOwn(texts, text);

/** Those of the household in which nobody has written the recipe. If that is not clear, all of them. */
export function languagesFor(recipe: RecipeTexts, languages: Locale[]): Locale[] {
  if (languages.length === 0) return [];
  const own = languageOfTexts(textsOf(recipe));
  return languages.filter((language) => language !== own);
}

/** Texts that are missing in exactly these languages, so that one request can ask for all of them. */
export type Wanted = { texts: string[]; languages: Locale[] };

/** What is missing of a recipe in the `languages` of the household. Empty if there is nothing to do. */
export function wantedFor(recipe: RecipeTexts, languages: Locale[], known: Partial<Record<Locale, Dictionary>>): Wanted[] {
  const all = textsOf(recipe);
  const missing = languagesFor(recipe, languages).map((language) => ({
    language, texts: all.filter((text) => !isIn(known[language] ?? {}, text)),
  }));
  return [...Map.groupBy(missing, ({ texts }) => JSON.stringify(texts)).values()]
    .map((group) => ({ texts: group[0]!.texts, languages: group.map(({ language }) => language) }))
    .filter(({ texts }) => texts.length > 0);
}

/** A text for somebody. `lang` is there if it is in another language than the page around it. */
export type Shown = { text: string; lang?: Lang };
/** The same for the name of a dish beside other things. */
export type Titled = { title: string; titleLang?: Lang };
export const titled = ({ text, lang }: Shown): Titled => ({ title: text, ...(lang && { titleLang: lang }) });

/**
 * What to show of a recipe to somebody who reads `language`. `texts` are those in it, if there are any. If nobody can tell
 * in which language it is written, there can be some all the same, see `languagesFor`.
 */
export function shownIn(recipe: RecipeTexts, language: Locale, texts: Dictionary | null): (text: string) => Shown {
  const own = languageOfTexts(textsOf(recipe));
  if (own === language) return (text) => ({ text });
  return (text) => {
    const translated = texts && isIn(texts, text) ? texts[text]! : text;
    return translated === text && own ? { text, lang: langOf(own) } : { text: translated };
  };
}
