import { withoutUmlauts, wordingOf } from "./food-words";
import { DIGITS, readLine } from "./ingredient-line";
import { measureOf } from "./measures";

// What the wording of an ingredient line adds to its amount and its food, for whoever cooks from it.

/** Between two numbers, or between a measure and its food. */
const JOINTS = new Set("bis oder to or a o of de".split(" "));
const PLURALS = ["", "n", "en", "e", "er", "s"];

/** Whether a line says anything beside an amount and `food`, such as "in Ringen" or "ca.". In doubt, it does. */
export function saysMore(line: string, food: string): boolean {
  const names = wordsOf(food);
  const { wording } = readLine(line);
  // A second amount, or a number that is none, as in "Typ 550".
  if (wording.split("|").length > 2 || /\d/.test(wording)) return true;
  const words = wordsOf(line).filter((word) => !/\d/.test(word));
  return words.some((word, index) => !(isAmountWord(word, index) || names.some((name) => isSameWord(word, name))));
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

const wordsOf = (text: string) => wordingOf(text).split(" ").filter(Boolean).map(withoutUmlauts);

const isAmountWord = (word: string, index: number) =>
  (index === 0 && word in DIGITS) || JOINTS.has(word) || measureOf(word, false, 100) !== undefined;

function isSameName(a: string, b: string): boolean {
  const [one, other] = [wordsOf(a), wordsOf(b)];
  const isIn = (word: string, words: string[]) => words.some((known) => isSameWord(word, known));
  return one.every((word) => isIn(word, other)) && other.every((word) => isIn(word, one));
}

const isSameWord = (a: string, b: string) => isFormOf(a, b) || isFormOf(b, a);
/** Not "Eis" of "Ei". */
const isFormOf = (form: string, word: string) => PLURALS.some((ending) => form === word + ending && (ending !== "s" || word.length > 2));
