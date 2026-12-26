import { readLine } from "@/domain/ingredient-line";
import { cut, tidyLines } from "./html";
import { INGREDIENTS, MAX_TITLE, type RawRecipe, STEPS } from "./json-ld";
import { parseServings } from "./servings";

const INGREDIENTS_HEADING = /^(?:zutaten|ingredients|ingredientes)\b/i;
const STEPS_HEADING =
  /^(?:zubereitung|anleitung|schritte|so geht|method|directions|instructions|preparation|steps|preparaci[oó]n|elaboraci[oó]n|instrucciones|pasos)/i;
/** Longer lines are sentences that only start with the same word. */
const MAX_HEADING = 40;
const BULLET = /^[-–•*·▢□☐✓]\s*/;
const STEP_NUMBER = /^\d{1,2}[.)]\s+/;
/** Sentences end with a full stop, and few ingredients are this long. */
const MIN_SENTENCE = 30;

/**
 * Reads a pasted recipe without AI: best by its headings, else by what looks like an ingredient. Null
 * without any ingredients. The title is empty if the text starts with them.
 */
export function readPlainText(text: string): RawRecipe | null {
  const lines = tidyLines(text);
  const heading = findHeading(lines, INGREDIENTS_HEADING);
  const stepsHeading = findHeading(lines, STEPS_HEADING);
  const first = heading >= 0 ? heading + 1 : lines.findIndex((line, index) => index !== stepsHeading && isIngredient(line));
  if (first < 0) return null;
  const end = stepsHeading >= first ? stepsHeading : first + lengthOfList(lines.slice(first));
  const ingredientLines = lines.slice(first, end).map((line) => line.replace(BULLET, "")).filter(Boolean);
  if (ingredientLines.length === 0) return null;

  const introEnd = Math.min(...[heading, stepsHeading, first].filter((index) => index >= 0));
  const intro = lines.slice(0, introEnd);
  const servings = [...intro.slice(1), lines[heading]].map(parseServings).find((count) => count !== null);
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

const findHeading = (lines: string[], heading: RegExp) =>
  lines.findIndex((line) => line.length <= MAX_HEADING && heading.test(line));

const isIngredient = (line: string) => !isStep(line) && (BULLET.test(line) || readLine(line).quantity !== null);

const isStep = (line: string) => STEP_NUMBER.test(line) || (line.length >= MIN_SENTENCE && /[.!]$/.test(line));

/** Without a heading for the steps, the list goes on until the first of them. */
function lengthOfList(lines: string[]): number {
  const firstStep = lines.findIndex(isStep);
  return firstStep < 0 ? lines.length : firstStep;
}
