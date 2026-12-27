import { AMOUNT, readAmount } from "@/domain/ingredient-line";
import { measureOf } from "@/domain/measures";

const FIRST = new RegExp(String.raw`^(${AMOUNT})(?: ?(\p{L}+)(\.?))?(?= \p{L})`, "iu");
const TIMES = /^ ?[x×](?!\p{L})/iu;

/**
 * Cuts a line after the amount it begins with, so that the amounts of all lines can stand below each other. Joined with
 * a space, both parts are its wording again. The amount is null if there is none, or if it would not make sense alone.
 */
export function splitAmount(line: string): { amount: string | null; food: string } {
  const [upToWord, number = "", , , word = "", stop] = FIRST.exec(line) ?? [];
  const isMeasure = (text: string, hasStop = false) => measureOf(text, hasStop, readAmount(number)?.max ?? 1) !== undefined;
  const amount = upToWord && (word === "" || isMeasure(word, stop === ".")) ? upToWord : number;
  const food = line.slice(amount.length + 1);
  const isWhole = amount === "" || line[amount.length] !== " " || TIMES.test(line.slice(amount.length)) || isMeasure(food);
  return isWhole ? { amount: null, food: line } : { amount, food };
}
