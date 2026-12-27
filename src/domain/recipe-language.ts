import type { Locale } from "@/i18n/locale";

// In which language a recipe is written, by its small words. That costs nothing, and the AI is only asked for the others.

const setOf = (words: string) => new Set(words.split(/\s+/));

/** Words that only one of the languages has, and that hardly any recipe does without. */
const SMALL_WORDS: Record<Locale, Set<string>> = {
  "de-CH": setOf(
    `und der das mit den dem ein eine einen einer für auf zum zur nach bis oder aus von vom im ins ca nicht noch dann dazu
     alles beiseite geben dazugeben beigeben schneiden mischen rühren kochen backen lassen stellen minuten etwas gehackt gerieben fein`,
  ),
  en: setOf(
    `and the with until for into or from then of to at on over it is add stir bake cook mix heat place about minutes cup cups
     tbsp tsp chopped sliced finely`,
  ),
  es: setOf(
    `y el la los las con del una por hasta al que se añadir mezclar cocer hornear cortar poner durante minutos cucharada
     cucharadas cucharadita taza picado picada unos sin`,
  ),
};
const LANGUAGES = Object.keys(SMALL_WORDS) as Locale[];

/** Fewer say nothing: many dishes have a foreign name. */
const MIN_WORDS = 3;
/** The language needs so many times the words of any other. */
const MIN_LEAD = 2;
/** Nothing that comes later changes the answer. */
const ENOUGH = 25;

/** Null if it is none of the languages of the app, or not clear. */
export function languageOfTexts(texts: string[]): Locale | null {
  const counts = new Map(LANGUAGES.map((language) => [language, 0]));
  for (const word of wordsOf(texts)) {
    for (const language of LANGUAGES) {
      if (!SMALL_WORDS[language].has(word)) continue;
      counts.set(language, counts.get(language)! + 1);
    }
    if (Math.max(...counts.values()) >= ENOUGH) break;
  }
  const [first, second] = [...counts].sort(([, a], [, b]) => b - a);
  return first![1] >= Math.max(MIN_WORDS, MIN_LEAD * second![1]) ? first![0] : null;
}

function* wordsOf(texts: string[]): Generator<string> {
  for (const text of texts) for (const [word] of text.toLowerCase().matchAll(/\p{L}+/gu)) yield word;
}
