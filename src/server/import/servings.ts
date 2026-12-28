import { cut, textLines } from "./html";

const MAX_WRITTEN = 100;

/** Numbers and all that can join them, so that no part of "1'000", "1 1/2" or "30 x 40" passes for a whole. */
const NUMBERS = String.raw`\d+(?:(?: ?(?:[-‐-―−/x×]|bis|oder|to|or|ou|a|à|o) ?|[ .,'’])\d+)*`;
const PERSONS = "pers|portion|port\\b|serving|people|gäste|raci|porci|comensal|porzion|convive|commensal|erwachsene|adult|enfant|bambin|kind\\b|kinder|child|kids?\\b|niñ";
const PIECES = "stück|stueck|stk|scheibe|piece|slice|unidad|pieza|pièce|pezz|tranche|fett[ae]|parts?\\b";
/** Before "Portionen", these tell the size of one, or that the number is for each, or for a dozen. */
const NO_ADJECTIVE = [
  "(?:[kmcd]?[glm]|gr|oz|lbs?|min|kcal|kj|pro|per|por|je|x) ",
  String.raw`\p{L}*(?:gram|met(?:er|re|ro)|lit(?:er|re|ro))`,
  "ounce|pound|cup|inch|minut|stund|hour|kalorie|calorie|dutzend|dozen|docena|heure|or[ae]\\b|douzaine|dozzin|tass|tazz",
].join("|");
/**
 * One word may stand between, as in "4 kleine Portionen". In "2 loaves serving 8", "serving" is a verb,
 * and in "2 Brote Portionen: 8", the portions have a number of their own.
 */
const DESCRIBED = String.raw`(?!${NO_ADJECTIVE})\p{L}+ (?!serving\b)(?:${PERSONS}|${PIECES})\p{L}*(?!\p{L}| ?:? ?\d)`;
const COUNTED = new RegExp(
  String.raw`(?<![\d½¼¾])(${NUMBERS})(?: ?(?:(${PERSONS})|${PIECES})| ${DESCRIBED})`,
  "giu",
);
const LEADS = "für|ca|circa|etwa|ergibt|reicht|menge|zutaten|serves|makes|yields?|for|about|para|rinde|rendimiento|pour|environ|quantité|per|dosi|quantità|ingrédients|ingredienti";
/** Nothing but the number, as in "Für 4", "Serves 6" or "Portionen: 4". */
const BARE = new RegExp(String.raw`^(?:(?:${LEADS}|(?:${PERSONS})\p{L}*)[ .:]+)*(${NUMBERS})$`, "iu");

/**
 * For how many a recipe is, from `recipeYield` in any of its forms, or null. All amounts are scaled
 * by it, so a wrong number does more harm than none: "1 Kuchen" or "26er Springform" do not count.
 */
export function parseServings(value: unknown): number | null {
  const texts = textsOf(value);
  for (const text of texts) {
    const counted = [...text.matchAll(COUNTED)];
    // "2 Erwachsene, 2 Kinder": only the household knows how much its children eat.
    if (counted.filter(([, , persons]) => persons).length > 1) return null;
    for (const [, numbers, persons] of counted) {
      const count = middle(numbers!, true);
      // One piece is the whole cake, and "1 Kuchen Portionen: 8" starts with one as well.
      if (count !== null && (persons || count > 1)) return count;
    }
  }
  // A bare "1" counts only if no other text says what it is about, as "1 Blech" does.
  const bare = texts.map((text) => BARE.exec(text)?.[1]);
  return bare[0] && bare.every(Boolean) ? middle(bare[0], false) : null;
}

const PEOPLE = String.raw`(?: ?(?:${PERSONS})\p{L}*| ${DESCRIBED})`;
const FOR = "für|for|para|pour|per|serves|feeds|sirve";
/** All that a line says is for how many it is, as in "Für 4", "Serves 6", "4 Portionen" or "Portionen: 4". */
const STATED = new RegExp(
  String.raw`^(?:(?:${LEADS})[ .:(]+)*(?:(?:${FOR}|(?:${PERSONS})\p{L}*)[ :]+(?:ca\.? )?${NUMBERS}(?:${PEOPLE})?|${NUMBERS}${PEOPLE})[ .:)]*$`,
  "iu",
);
/** As in the comment "Für 2 Personen zu viel". */
const JUDGED = String.raw`[^.,;:!?]{0,40}?(?<!\p{L})(?:zu ?(?:viel|wenig|gross|klein|knapp)|genug|too (?:much|little|big|small)|enough|plenty|demasiad\p{L}|(?:muy|más bien) poc[oa]|suficiente|de sobra|trop|assez|suffisant|tropp[oaie]|abbastanza|sufficient[ei])`;
/** "8 Personen haben das gekocht" says something else, but nobody cooks "für 4 Personen" by chance. */
const FOR_PEOPLE = new RegExp(String.raw`(?<!\p{L})(?:${FOR}) (?:ca\.? )?${NUMBERS}${PEOPLE}(?!\p{L}|${JUDGED})`, "giu");
/** "Per 2 servings" and "pour 4 portions into" are English, where they say something else than in Italian and French. */
const ENGLISH = /^per \S+ (?:serving|people|portion|persons?(?!\p{L}))|^pour .*(?: (?:of|in|into|onto|over)(?!\p{L}))$/iu;
/** What stands beside "pour 1 portion" then is about one serving, however many the recipe has. */
const VALUES = /kcal|kj(?!\p{L})|kalor|calor|nutri|nährwert|valeurs|valor[ie]/iu;

/** All servings that a text states, line by line. A number alone is as likely a rating or a time. */
export function statedServings(lines: string[]): number[] {
  const stated = lines.flatMap((line) => {
    const text = line.slice(0, 200);
    if (STATED.test(text)) return [text.replace(/[ .:)]+$/, "")];
    const isOfOne = (words: string) => VALUES.test(text) && parseServings(words) === 1;
    return [...text.matchAll(FOR_PEOPLE)]
      .filter(({ 0: words, index }) => !ENGLISH.test(words + /^(?: \p{L}+)?/u.exec(text.slice(index + words.length))![0]) && !isOfOne(words))
      .map(([words]) => words);
  });
  return stated.map(parseServings).filter((count) => count !== null);
}

/** How the recipe says it, for the person who has to answer instead. Of several texts, the longest says most. */
export function writtenServings(value: unknown): string | null {
  const [longest] = textsOf(value).sort((a, b) => b.length - a.length);
  return longest ? cut(longest, MAX_WRITTEN) : null;
}

const textsOf = (value: unknown) => [value].flat().slice(0, 10).map(yieldText).filter(Boolean);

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
