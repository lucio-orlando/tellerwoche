import { textLines } from "./html";

const PORTION =
  /^(person|pers|portion|port|serving|people|stück|stueck|stk|scheibe|piece|slice|persona|raci|porci|comensal|unidad|pieza)/i;
const MEASURE = /^([×°%"]|(x|mm|cm|m|mg|g|gr|gramm|kg|ml|cl|dl|l|liter|litros?|min|minuten|minutes|std|stunden|h|oz|lbs?|cups?)$)/i;
/** A number or a range, and what follows it. */
const AMOUNT =
  /(?<![\d.,])(\d{1,3}(?:[.,]\d{1,2})?)(?: ?(?:-|–|—|bis|oder|to|or|a|o) ?(\d{1,3}))?(?![\d.,]*\d) ?([\p{L}×°%"]*)/giu;

/**
 * For how many a recipe is, from `recipeYield` in any of its forms. The middle of a range, rounded
 * up. A number of portions counts more than any other, as in "1 Kuchen (12 Stücke)".
 */
export function parseServings(value: unknown): number | null {
  const text = [value].flat().slice(0, 10).map(yieldText).join("; ");
  const amounts = [...text.matchAll(AMOUNT)]
    .map(([, from, to, unit]) => ({ count: middle(from!, to), unit: unit! }))
    .filter(({ count, unit }) => count >= 1 && !MEASURE.test(unit));
  return (amounts.find(({ unit }) => PORTION.test(unit)) ?? amounts[0])?.count ?? null;
}

function middle(from: string, to = from): number {
  const [low, high] = [from, to].map((number) => Number(number.replace(",", ".")));
  return low! < 1 ? 0 : Math.round((low! + high!) / 2);
}

function yieldText(value: unknown): string {
  if (typeof value === "string") return textLines(value.slice(0, 200)).join("; ");
  if (typeof value === "number") return value > 0 ? String(value) : "";
  if (typeof value !== "object" || value === null) return "";
  const { value: count, minValue, maxValue, unitText } = value as Record<string, unknown>;
  const written = (part: unknown) => (typeof part === "object" ? "" : yieldText(part));
  return minValue && maxValue
    ? `${written(minValue)}-${written(maxValue)} ${written(unitText)}`
    : `${written(count)} ${written(unitText)}`;
}
