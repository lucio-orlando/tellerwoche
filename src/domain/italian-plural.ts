/** The first ending that fits counts: "pesca" becomes "pesche", and "arancia" "arance". */
const ENDINGS: [RegExp, string][] = [
  [/(?<=[^aeiou])cia$/, "ce"], [/(?<=[^aeiou])gia$/, "ge"], [/ca$/, "che"], [/ga$/, "ghe"], [/ico$/, "ici"], [/co$/, "chi"], [/go$/, "ghi"],
  [/io$/, "i"], [/a$/, "e"], [/o$/, "i"],
  // Most other words with an "e" at the end are plurals already, such as "lenticchie".
  [/(?<=on|al|il|ic|oc|sc|nt|am|um|fior|verd)e$/, "i"],
  // Foreign words and those with an accent at the end stay: "yogurt", "caffè".
  [/$/, ""],
];
/** "Paste" stays out, as it means something else in half of the languages: curry paste is no pasta. */
const EXCEPTIONS: Record<string, string> = { uovo: "uova", asparago: "asparagi", fico: "fichi", pasta: "pasta" };

/** Italian words change their end: "cipolla, cipolle", "pomodoro, pomodori", "zucca, zucche". */
export function italianPluralOf(word: string): string {
  const exception = EXCEPTIONS[word.toLowerCase()];
  if (exception) return word.charAt(0) + exception.slice(1);
  const [pattern, ending] = ENDINGS.find(([one]) => one.test(word))!;
  return word.replace(pattern, ending);
}
