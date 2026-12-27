import { AMOUNT, readAmount } from "@/domain/ingredient-line";
import { measureOf } from "@/domain/measures";

const START = new RegExp(String.raw`^(${AMOUNT})(?: ?(\p{L}+)(\.?))?`, "iu");
const WORD_NEXT = /^ \p{L}/u;
const ANYTHING_NEXT = /^ +\S/;
/** The amount is not over yet: "2 x 250 g", "500 g / 1 Packung", "1 EL + 1 TL". */
const GOES_ON = /^ +(?:[-–—/+=&,;:]|[x×](?!\p{L}))/iu;

/**
 * Cuts a line after the amount it begins with, so that the amounts of all lines can stand below each other. Joined with
 * a space, both parts are its wording again. A number and its measure are never cut apart. The amount is null if there is
 * none, or if there is no place to cut after it.
 */
export function splitAmount(line: string): { amount: string | null; food: string } {
  const [withWord = "", number = "", , , word = "", stop] = START.exec(line) ?? [];
  const hasMeasure = measureOf(word, stop === ".", readAmount(number)?.max ?? 1) !== undefined;
  const amount = hasMeasure ? withWord : number;
  const rest = line.slice(amount.length);
  const isCut = amount !== "" && (hasMeasure ? ANYTHING_NEXT : WORD_NEXT).test(rest) && !GOES_ON.test(rest);
  return isCut ? { amount, food: rest.slice(1) } : { amount: null, food: line };
}
