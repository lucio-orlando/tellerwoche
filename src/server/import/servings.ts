import { textLines } from "./html";

/** Numbers and all that can join them, so that no part of "1'000", "1 1/2" or "30 x 40" passes for a whole. */
const NUMBERS = String.raw`\d+(?:(?: ?(?:[-‐-―−/x×]|bis|oder|to|or|a|à|o) ?|[ .,'’])\d+)*`;
const PERSONS = "pers|portion|port\\b|serving|people|gäste|raci|porci|comensal";
const PIECES = "stück|stueck|stk|scheibe|piece|slice|unidad|pieza";
const COUNTED = new RegExp(String.raw`(?<![\d½¼¾])(${NUMBERS}) ?(?:(${PERSONS})|${PIECES})`, "giu");
/** Nothing but the number, as in "Für 4", "Serves 6" or "Portionen: 4". */
const BARE = new RegExp(
  String.raw`^(?:(?:für|ca|circa|etwa|ergibt|serves|makes|for|about|para|(?:${PERSONS})\p{L}*)[ .:]+)*(${NUMBERS})$`,
  "iu",
);

/**
 * For how many a recipe is, from `recipeYield` in any of its forms, or null. All amounts are scaled
 * by it, so a wrong number does more harm than none: "1 Kuchen" or "26er Springform" do not count.
 */
export function parseServings(value: unknown): number | null {
  const texts = [value].flat().slice(0, 10).map(yieldText).filter(Boolean);
  for (const text of texts) {
    for (const [, numbers, persons] of text.matchAll(COUNTED)) {
      const count = middle(numbers!, true);
      // One piece is the whole cake.
      if (count !== null && (persons || count > 1)) return count;
    }
  }
  // Of "1" and "1 Blech", the second says what the first is about.
  const bare = texts.map((text) => BARE.exec(text)?.[1]);
  return bare[0] && bare.every(Boolean) ? middle(bare[0], false) : null;
}

/** The middle of a range, rounded up. A slash means a range in "4/6 personas", but not in "1/2 Portion". */
function middle(numbers: string, slashIsRange: boolean): number | null {
  const [, from, joint, to] = /^(\d{1,3}(?:[.,]\d{1,2})?)(?: ?([^\d.,'’ ]+) ?(\d{1,3}))?$/.exec(numbers) ?? [];
  if (!from) return null;
  const low = Number(from.replace(",", "."));
  const high = to ? Number(to) : low;
  const isFraction = joint === "/" && (!slashIsRange || low < 2);
  if (low < 1 || high < low || isFraction || /^[x×]$/i.test(joint ?? "")) return null;
  return Math.round((low + high) / 2);
}

function yieldText(value: unknown): string {
  if (typeof value === "string") return textLines(value.slice(0, 200)).join("; ");
  if (typeof value === "number") return value > 0 ? String(value) : "";
  if (typeof value !== "object" || value === null) return "";
  const { value: count, minValue, maxValue, unitText } = value as Record<string, unknown>;
  const written = (part: unknown) => (typeof part === "object" ? "" : yieldText(part));
  const range = minValue && maxValue ? `${written(minValue)}-${written(maxValue)}` : written(count);
  return `${range} ${written(unitText)}`.trim();
}
