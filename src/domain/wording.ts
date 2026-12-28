import { withoutUmlauts, wordingOf } from "./food-words";
import { DIGITS, readLine } from "./ingredient-line";
import { MEASURE_OF_WORDS, measureOf } from "./measures";

// What the wording of an ingredient line adds to its amount and its food, for whoever cooks from it.

/** Between two numbers, or between a measure and its food. */
const JOINTS = new Set("bis oder to or a o of de ou d du des di del dell".split(" "));
const PLURALS = ["", "n", "en", "e", "er", "s", "x"];
/** Italian words change their end: "cipolla, cipolle", "pomodoro, pomodori", "zucca, zucche". */
const ITALIAN_PLURALS = [["cia", "ce"], ["gia", "ge"], ["ca", "che"], ["ga", "ghe"], ["co", "chi"], ["go", "ghi"], ["io", "i"], ["a", "e"], ["o", "i"], ["e", "i"]] as const;
/** Foods of their own, and no plural of "pasta", "latta", "sala" and "panna". */
const NO_PLURALS = new Set(["paste", "latte", "sale", "panne"]);

/** Whether a line says anything beside an amount and `food`, such as "in Ringen" or "ca.". In doubt, it does. */
export function saysMore(line: string, food: string): boolean {
  const names = wordsOf(food);
  const { wording } = readLine(line);
  // A second amount, or a number that is none, as in "Typ 550".
  if (wording.split("|").length > 2 || /\d/.test(wording)) return true;
  // One word for "c. à s.", so that nothing of it is taken for a word of its own.
  const words = plainWordsOf(line.replace(MEASURE_OF_WORDS, "el"));
  return words.some((word, index) => !(isOfAmount(word, words[index - 1]) || names.some((name) => isSameWord(withoutUmlauts(word), name))));
}

/** What to call one piece of a food and what several, or null if nobody can tell from here. */
export type PieceNames = { one: string | null; many: string | null };

/** The food data only has the singular, so the plural comes from the wording. `food` is null as long as nobody has confirmed it. */
export function pieceNames(line: string, food: string | null): PieceNames {
  const { name, plainName, quantity } = readLine(line);
  const word = food === null || isSameName(plainName, food) ? name || null : null;
  const isPlural = quantity !== null && quantity.max > 1;
  return { one: food ?? (isPlural ? null : word), many: isPlural ? word : null };
}

/** Raw and dry goes without saying, and so do remarks on how the values were found. */
const IMPLIED = /\s*\((?:ohne Zu|Durchschnitt|Mittelwert)[^)]*\)|\b(?:roh|trocken)\b/g;

/** The whole name of a food in the source, for whoever chooses between similar ones. Null if the short one says as much. */
export function fullNameOf(name: string, sourceName: string | null): string | null {
  if (!sourceName) return null;
  const short = withoutUmlauts(name.toLowerCase());
  return wordsOf(sourceName.replace(IMPLIED, "")).every((word) => short.includes(word)) ? null : sourceName;
}

const plainWordsOf = (text: string) => wordingOf(text).split(" ").filter(Boolean);
const wordsOf = (text: string) => plainWordsOf(text).map(withoutUmlauts);

/** `before` is the word in front, if there is one. Only after a number, or at the start, a measure is one: "200 g Speck, Scheiben" says how it is cut. */
function isOfAmount(word: string, before: string | undefined): boolean {
  if (/\d/.test(word) || JOINTS.has(word) || (before === undefined && word in DIGITS)) return true;
  // One that is none of our units, as in "2 Stangen Lauch", is named nowhere else.
  return (before === undefined || /^\d+$/.test(before) || before in DIGITS) && Boolean(measureOf(word, false, 100)?.unit);
}

function isSameName(a: string, b: string): boolean {
  const [one, other] = [wordsOf(a), wordsOf(b)];
  const isIn = (word: string, words: string[]) => words.some((known) => isSameWord(word, known));
  return one.every((word) => isIn(word, other)) && other.every((word) => isIn(word, one));
}

/** Whether one is the plural of the other. Both are without umlauts. */
export const isSameWord = (a: string, b: string) => isFormOf(a, b) || isFormOf(b, a);
/** Not "Eis" of "Ei". */
const isFormOf = (form: string, word: string) =>
  PLURALS.some((ending) => form === word + ending && (ending !== "s" || word.length > 2)) || isItalianPlural(form, word) || (form === "uova" && word === "uovo");
/** Shorter words are too alike. Only the first ending that fits counts: "pesca" becomes "pesche", and "pesce" is fish. */
function isItalianPlural(form: string, word: string): boolean {
  const [one, many] = ITALIAN_PLURALS.find(([one]) => word.endsWith(one)) ?? [];
  return one !== undefined && word.length > 3 && !NO_PLURALS.has(form) && form === word.slice(0, -one.length) + many;
}
