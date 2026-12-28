import type { OtherLocale } from "@/i18n/locale";

// How a recipe writes several of a food: "3 finocchi" for "Finocchio". In German, English and Spanish, and mostly in
// French, the search finds the singular by itself. Italian words change their end, which nobody can take back safely:
// "paste" could be "pasta". So their plurals stand in the food list.

/** Whatever follows says more about the food and stays as it is: "fagiolo dall’occhio" becomes "fagioli dall’occhio". */
const REST: Partial<Record<OtherLocale, RegExp>> = {
  fr: /[,(]| (?:de|du|des|à|au|aux|en|avec|sans|et|pour|dans|sur) | d[’']/iu,
  it: /[,(]| (?:di|da|in|al|alla|allo|ai|alle|con|senza|e|per|dei|del|della) | d[’']| (?:all|dell|dall)[’']/iu,
};
const ENDINGS: Partial<Record<OtherLocale, [RegExp, string][]>> = {
  fr: [[/[sxz]$/, "$&"], [/(?<=eau|eu)$/i, "x"], [/al$/, "aux"], [/$/, "s"]],
  it: [
    [/(?<=[^aeiou])cia$/, "ce"], [/(?<=[^aeiou])gia$/, "ge"], [/ca$/, "che"], [/ga$/, "ghe"], [/ico$/, "ici"], [/co$/, "chi"], [/go$/, "ghi"],
    [/io$/, "i"], [/a$/, "e"], [/o$/, "i"],
    // Most other words with an "e" at the end are plurals already, such as "lenticchie".
    [/(?<=on|al|il|ic|oc|sc|nt|am|um|fior|verd)e$/, "i"],
    // Foreign words and those with an accent at the end stay: "yogurt", "caffè".
    [/$/, ""],
  ],
};
/** "Paste" stays out, as it means something else in half of the languages: curry paste is no pasta. */
const EXCEPTIONS: Record<string, string> = { chou: "choux", bleu: "bleus", uovo: "uova", asparago: "asparagi", fico: "fichi", pasta: "pasta" };

/** Several of a food that has this name, or null if the language needs no help or the name stays the same. */
export function pluralOf(name: string, locale: OtherLocale): string | null {
  const endings = ENDINGS[locale];
  if (!endings) return null;
  const end = REST[locale]!.exec(name)?.index ?? name.length;
  const words = name.slice(0, end).split(" ").map((word) => {
    const exception = EXCEPTIONS[word.toLowerCase()];
    const [pattern, ending] = endings.find(([one]) => one.test(word))!;
    return exception ? word.charAt(0) + exception.slice(1) : word.replace(pattern, ending);
  });
  const plural = words.join(" ") + name.slice(end);
  return plural === name ? null : plural;
}
