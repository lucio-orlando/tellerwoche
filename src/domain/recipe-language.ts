import { type Locale, LOCALES } from "@/i18n/locale";

// In which language a recipe is written, by its small words. That costs nothing, and the AI is only asked for the others.

const setOf = (words: string) => new Set(words.split(/\s+/));

/** The last two are not languages of the app, but look much like Spanish. */
type Known = Locale | "fr" | "it";

/**
 * Words that hardly any recipe does without, each in one list only. "La", "con" or "una" say nothing, as several of the
 * languages have them.
 */
const SMALL_WORDS: Record<Known, Set<string>> = {
  "de-CH": setOf(
    `und der das mit den dem ein eine einen einer für auf zum zur nach bis oder aus von vom im ins ca nicht noch dann dazu
     alles beiseite geben dazugeben beigeben schneiden mischen rühren kochen backen lassen stellen minuten etwas gehackt gerieben fein`,
  ),
  en: setOf(
    `and the with until for into or from then of to at on over it is add stir bake cook mix heat place about cup cups
     tbsp tsp chopped sliced finely`,
  ),
  es: setOf(
    `y el los las por para hasta añadir agregar mezclar cocer cocinar hornear cortar poner batir minutos cucharada
     cucharadas cucharadita cucharaditas taza tazas picado picada picados picadas unos unas sin`,
  ),
  fr: setOf(
    `le les et dans avec aux au une sur jusqu puis pendant cuire ajouter mélanger verser mettre cuillère cuillères soupe
     œufs beurre farine`,
  ),
  it: setOf(
    `il gli nel nella dei delle della di e ed per fino aggiungere mescolare cuocere tagliare versare mettere minuti cucchiaio
     cucchiai cucchiaino uova burro`,
  ),
};
const LANGUAGE_OF = new Map(Object.entries(SMALL_WORDS).flatMap(([language, words]) => [...words].map((word) => [word, language as Known])));

/** Fewer say nothing: many dishes have a foreign name. */
const MIN_WORDS = 3;
/** The language needs so many times the words of any other. */
const MIN_LEAD = 2;
/** Nothing that comes later changes the answer. */
const ENOUGH = 25;

/** Null if it is none of the languages of the app, or not clear. */
export function languageOfTexts(texts: string[]): Locale | null {
  const counts: Record<Known, number> = { "de-CH": 0, en: 0, es: 0, fr: 0, it: 0 };
  for (const word of wordsOf(texts)) {
    const language = LANGUAGE_OF.get(word);
    if (language && ++counts[language] >= ENOUGH) break;
  }
  const [[first, most], [, next]] = Object.entries(counts).sort(([, a], [, b]) => b - a) as [[Known, number], [Known, number]];
  const isClear = most >= Math.max(MIN_WORDS, MIN_LEAD * next);
  return isClear ? LOCALES.find((locale) => locale === first) ?? null : null;
}

function* wordsOf(texts: string[]): Generator<string> {
  for (const text of texts) for (const [word] of text.toLowerCase().matchAll(/\p{L}+/gu)) yield word;
}
