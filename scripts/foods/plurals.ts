import { italianPluralOf } from "@/domain/italian-plural";
import type { OtherLocale } from "@/i18n/locale";

// How a recipe writes several of a food: "3 finocchi" for "Finocchio". In German, English and Spanish, and mostly in
// French, the search finds the singular by itself. Italian words change their end, which nobody can take back safely:
// "paste" could be "pasta". So their plurals stand in the food list.

/** Whatever follows says more about the food and stays as it is: "fagiolo dall’occhio" becomes "fagioli dall’occhio". */
const REST: Partial<Record<OtherLocale, RegExp>> = {
  fr: /[,(]| (?:de|du|des|à|au|aux|en|avec|sans|et|pour|dans|sur) | d[’']/iu,
  it: /[,(]| (?:di|da|in|al|alla|allo|ai|alle|con|senza|e|per|dei|del|della) | d[’']| (?:all|dell|dall)[’']/iu,
};
const FRENCH_ENDINGS: [RegExp, string][] = [[/[sxz]$/, "$&"], [/(?<=eau|eu)$/i, "x"], [/al$/, "aux"], [/$/, "s"]];
const FRENCH_EXCEPTIONS: Record<string, string> = { chou: "choux", bleu: "bleus" };
const PLURAL_OF: Partial<Record<OtherLocale, (word: string) => string>> = { fr: frenchPluralOf, it: italianPluralOf };

function frenchPluralOf(word: string): string {
  const exception = FRENCH_EXCEPTIONS[word.toLowerCase()];
  if (exception) return word.charAt(0) + exception.slice(1);
  const [pattern, ending] = FRENCH_ENDINGS.find(([one]) => one.test(word))!;
  return word.replace(pattern, ending);
}

/** Several of a food that has this name, or null if the language needs no help or the name stays the same. */
export function pluralOf(name: string, locale: OtherLocale): string | null {
  const pluralOfWord = PLURAL_OF[locale];
  if (!pluralOfWord) return null;
  const end = REST[locale]!.exec(name)?.index ?? name.length;
  const words = name.slice(0, end).split(" ").map(pluralOfWord);
  const plural = words.join(" ") + name.slice(end);
  return plural === name ? null : plural;
}
