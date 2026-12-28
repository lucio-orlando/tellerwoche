import { startsWithAmount } from "@/domain/ingredient-line";
import { tidyLines } from "@/domain/tidy-lines";
import { cut } from "./html";
import { INGREDIENTS, MAX_TITLE, type RawRecipe, STEPS } from "./json-ld";
import { parseServings, statedServings } from "./servings";

const INGREDIENTS_HEADING = /^(?:zutaten|ingr[eé]dients|ingredientes|ingredienti)\b/i;
const STEPS_HEADING =
  /^(?:zubereitung|anleitung|schritte|so geht|method|directions|instructions|preparation|steps|preparaci[oó]n|elaboraci[oó]n|instrucciones|pasos|pr[eé]paration|[eé]tapes|r[eé]alisation|marche à suivre|m[eé]thode|preparazione|procedimento|istruzioni|svolgimento|passaggi|come si prepara)/i;
/** Longer lines are sentences that only start with the same word. */
const MAX_HEADING = 40;
export const BULLET = /^[-–•*·▢□☐✓]\s*/;
const STEP_NUMBER = /^\d{1,2}[.)](?:\s+|$)/;
/** Little pictures in front of a line, also behind its bullet. The empty box is one for Unicode, but here a bullet. */
const PICTURES = /^([-–•*·▢□☐✓]\s*)?(?:(?!☐)[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{FE0F}\u{200D}]\s*)+/u;
/** How chats write bold and italic. A star with a space behind it is a bullet, and one at the end leads to a footnote. */
const EMPHASIS = /^([*_]+)(?=\S)([^*_]+)\1/;
/** How an AI writes bold, also in the middle of a line. */
const BOLD = /\*\*(?=\S)([^*]+)\*\*/g;
/** The number of a step as a picture, such as 1️⃣. */
const PICTURED_NUMBER = /^((?:\d\u{FE0F}?\u{20E3})+)[.):]?\s*/u;
/** Sentences end with a full stop, and few ingredients are this long. */
const MIN_SENTENCE = 30;

/**
 * Reads a pasted recipe without AI: best by its headings, else by what looks like an ingredient. Null
 * without any ingredients. The title is empty if the text starts with them.
 */
export function readPlainText(text: string): RawRecipe | null {
  const lines = tidyLines(text).map(undecorated).filter(Boolean);
  const heading = findHeading(lines, INGREDIENTS_HEADING);
  const stepsHeading = findStepsHeading(lines, heading);
  // "Für 4 Personen" often stands between the heading and the list.
  const below = lines[heading + 1] ?? "";
  const isServings = heading >= 0 && statedServings([below]).length > 0;
  const first = heading >= 0 ? heading + (isServings ? 2 : 1) : lines.findIndex((line, index) => index !== stepsHeading && isIngredient(line));
  if (first < 0) return null;
  const end = stepsHeading >= first ? stepsHeading : first + lengthOfList(lines.slice(first));
  const ingredientLines = lines.slice(first, end).map((line) => line.replace(BULLET, "")).filter(Boolean);
  if (ingredientLines.length === 0) return null;

  const introEnd = Math.min(...[heading, stepsHeading, first].filter((index) => index >= 0));
  const intro = lines.slice(0, introEnd);
  const servings = parseServings(lines[heading]) ?? statedServings(isServings ? [below] : intro)[0];
  const steps =
    stepsHeading < 0 ? lines.slice(end)
    : stepsHeading < first ? lines.slice(stepsHeading + 1, heading >= 0 ? heading : first)
    : lines.slice(stepsHeading + 1);
  return {
    title: cut(intro[0] ?? "", MAX_TITLE),
    servings: servings ?? null,
    ingredientLines: ingredientLines.slice(0, INGREDIENTS.lines).map((line) => cut(line, INGREDIENTS.length)),
    steps: steps
      .map((line) => cut(line.replace(STEP_NUMBER, "").replace(BULLET, ""), STEPS.length))
      .filter(Boolean)
      .slice(0, STEPS.lines),
    imageUrl: null,
  };
}

/** A line of a chat or a post as it would stand in a book. */
const undecorated = (line: string) =>
  line
    .replace(BOLD, "$1")
    .replace(PICTURES, "$1")
    .replace(EMPHASIS, "$2")
    .replace(PICTURED_NUMBER, (_all, number: string) => `${number.replace(/\D/g, "")}. `);

const findHeading = (lines: string[], heading: RegExp) =>
  lines.findIndex((line) => line.length <= MAX_HEADING && heading.test(line));

/** "Préparation : 20 min" above the ingredients is a time. Below them, it can be the title as well. */
function findStepsHeading(lines: string[], ingredientsHeading: number): number {
  const isTime = (line: string) => /\d/.test(line);
  const title = findHeading(lines.map((line) => (isTime(line) ? "" : line)), STEPS_HEADING);
  if (title >= 0) return title;
  const below = findHeading(lines.slice(ingredientsHeading + 1), STEPS_HEADING);
  return ingredientsHeading >= 0 && below >= 0 ? ingredientsHeading + 1 + below : -1;
}

/** Lines that also start with a number: "4.8", "35 Minuten", "350 kcal", "4 Personen", "128 Bewertungen". */
const FACT =
  /^[^\p{L}]*(?:$|min|std|stund|hours?|h |sek|sec|tage?|days?|kcal|kj|kalor|calor|person|port|raci|comensal|people|serving|bewert|stern|star|review|rating|komment|comment|valorac|opini|grad|heure|jours?\b|ore?\b|ora\b|giorn|porz|avis|étoile|stell|voti|recension|convive)/iu;

/** Whether a line looks like an ingredient, also without a heading above it. */
export const isIngredient = (line: string) =>
  !isStep(line) && !FACT.test(line) && (BULLET.test(line) || startsWithAmount(line));

const isStep = (line: string) => STEP_NUMBER.test(line) || (line.length >= MIN_SENTENCE && /[.!]$/.test(line));

/** Without a heading for the steps, the list goes on until the first of them. */
function lengthOfList(lines: string[]): number {
  const firstStep = lines.findIndex(isStep);
  return firstStep < 0 ? lines.length : firstStep;
}
