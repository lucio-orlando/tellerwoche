import { type Amount, isSameAmount, type ReadLine, readLine } from "@/domain/ingredient-line";
import { hasNoValues } from "@/domain/nutrition";
import { toGrams } from "@/domain/units";
import { weighWritten } from "@/domain/written-weight";
import { isShortName } from "@/domain/food-words";
import { AiLimitError, AiUnavailableError } from "../ai/errors";
import type { RecipeAi, SplitLine } from "../ai/provider";
import type { MemberCtx } from "../ctx";
import { getFoods, type Match, matchFood, type WeighedFood } from "../foods";
import { type Memory, recall } from "../recipe-memory";
import type { NewLine } from "../recipes";
import { createQueue } from "./queue";

/** Why the AI did not help: there is no key, it gave no answer, or what is allowed is used up. */
export type AiProblem = "off" | "failed" | "day" | "month";

export class AiOffError extends AiUnavailableError {
  constructor() {
    super("There is no key for the AI");
  }
}

/** Every other error is a fault of ours, and is thrown again. */
export function aiProblemOf(error: unknown): AiProblem {
  if (error instanceof AiLimitError) return error.limit;
  if (error instanceof AiOffError) return "off";
  if (error instanceof AiUnavailableError) return "failed";
  throw error;
}

/** Of a line that somebody has read already, by its index. */
export type KnownParts = Map<number, SplitLine>;

/** A long recipe must not take all connections to the database. */
const inTurn = createQueue({ atOnce: 4, waiting: 1000 });

type Options = {
  /** Without them, the AI is asked. */
  known?: KnownParts;
  /** Lines that may not stand like this in the recipe, by their index. They are never certain. */
  doubted?: ReadonlySet<number>;
};

/**
 * Turns the lines of a recipe into ingredients, in their order: those that the household has answered
 * without AI, then those whose parts are known, and the rest with one request. If that fails, `error`
 * says why, and the lines stay open for a person.
 */
export async function resolveLines(
  ctx: MemberCtx,
  originalLines: string[],
  ai: RecipeAi | null,
  { known = new Map(), doubted }: Options = {},
): Promise<{ lines: NewLine[]; error?: unknown }> {
  const read = new Map(originalLines.map((text) => [text, readLine(text)]));
  const memory = await recall(ctx, read);
  const unread = originalLines
    .map((text, index) => ({ index, text }))
    .filter(({ index, text }) => !known.has(index) && !isAnswered(text, read.get(text)!, memory));
  const parts = new Map(known);
  let error: unknown;
  try {
    if (unread.length > 0 && !ai) throw new AiOffError();
    for (const line of unread.length > 0 ? await ai!.splitLines(unread) : []) parts.set(line.index, line);
  } catch (reason) {
    aiProblemOf(reason);
    error = reason;
  }
  const matched = await Promise.all(
    originalLines.map((text, index) => matchLine(ctx, read.get(text)!, parts.get(index), memory)),
  );
  const foods = await getFoods(ctx, [...new Set(matched.flatMap(({ match }) => match?.foodId ?? []))]);
  const lines = matched.map((found, index) => {
    const originalLine = originalLines[index]!;
    const line = toIngredient(originalLine, found, foods.get(found.match?.foodId ?? ""), memory);
    return doubted?.has(index) && line.status !== "unresolved" ? { ...line, uncertain: true } : line;
  });
  return { lines, error };
}

/** Whether nobody has to be asked: the household knows the food, and the amount stands in the line. */
const isAnswered = (text: string, line: ReadLine, memory: Memory): boolean =>
  memory.answerOf(text) !== undefined || (memory.foodOf(line) !== undefined && line.hasAmount && line.isClear);

type Found = {
  line: ReadLine;
  parts: SplitLine | undefined;
  match: Match;
  /** Whether everything that the line says about the food is part of what we or the household know. */
  isFoodSure: boolean;
};

async function matchLine(ctx: MemberCtx, line: ReadLine, parts: SplitLine | undefined, memory: Memory): Promise<Found> {
  const confirmed = memory.foodOf(line);
  if (confirmed) return { line, parts, match: { foodId: confirmed, confidence: "confirmed" }, isFoodSure: true };
  if (!parts) return { line, parts, match: null, isFoodSure: false };
  const { own, guess } = await inTurn(async () => ({
    own: await exactMatches(ctx, line),
    guess: parts.foodName ? await matchFood(ctx, parts.foodName, line) : null,
  }));
  // The AI may leave out how it is prepared, or which type of flour it is.
  const isFoodSure = own.some((match) => match?.foodId === guess?.foodId);
  return { line, parts, match: own[0] ?? guess, isFoodSure };
}

/** What the line itself calls the food, first with all words that matter. */
async function exactMatches(ctx: MemberCtx, { name, plainName, isCanned }: ReadLine): Promise<Match[]> {
  const matches = [];
  for (const words of new Set([name, plainName])) {
    matches.push(isShortName(words) ? await matchFood(ctx, words, { isCanned }) : null);
  }
  return matches.filter(isKnown);
}

const isKnown = (match: Match) => match !== null && match.confidence !== "fuzzy";

/**
 * Certain is only what a person has confirmed, or a reading that leaves out nothing in the line. All
 * else is a suggestion, as one question too many does less harm than one wrong value.
 */
function toIngredient(originalLine: string, found: Found, food: WeighedFood | undefined, memory: Memory): NewLine {
  const { line, parts, match, isFoodSure } = found;
  const { foodName = null, note = null, kind = "food" } = parts ?? {};
  const open = { originalLine, quantity: null, unit: null, foodWord: foodName, foodId: null, note, uncertain: false };
  const foodId = match?.foodId ?? null;

  const answer = memory.answerOf(originalLine);
  if (answer) return { ...open, status: answer.status, foodId: answer.status === "ignored" ? null : (foodId ?? answer.foodId) };
  if (kind === "not_food" && (line.isNoFood || !isKnown(match))) {
    return { ...open, foodWord: null, status: "ignored", uncertain: !line.isNoFood };
  }
  const { quantity, unit, isSure } = amountOf(line, parts, food, isKnown(match));
  const isRead = foodName !== null || match?.confidence === "confirmed";
  if (kind === "food" && !(match && isRead)) return { ...open, quantity, unit, status: "unresolved" };

  const isNothing = food !== undefined && hasNoValues(food.per100g);
  // Whoever adds 20 g of butter "to taste" still adds butter.
  const isBath = isFryingBath(line, { quantity, unit }, food);
  const isCounted = !isBath && (kind === "food" || (line.hasAmount && match !== null));
  const isCertain = isFoodSure && (isCounted ? kind === "food" && (isSure || isNothing) : kind === "to_taste" && isNothing);
  return { ...open, quantity, unit, foodId, status: isCounted ? "ok" : "to_taste", uncertain: !isCertain };
}

/** More than this stays in the pan. */
const MAX_EATEN_FRYING_FAT = 50;

/** A litre of oil for frying is not eaten, but three spoons of it are. */
function isFryingBath({ isForFrying }: ReadLine, { quantity, unit }: Amount, food: WeighedFood | undefined): boolean {
  if (!isForFrying || !food || food.per100g.fat < 80) return false;
  const grams = toGrams(quantity, unit, food.portions);
  return grams === null || grams > MAX_EATEN_FRYING_FAT;
}

/** The amount of the line itself. What the AI read is only taken where the line can be understood in several ways. */
function amountOf(
  line: ReadLine,
  parts: SplitLine | undefined,
  food: WeighedFood | undefined,
  isKnownFood: boolean,
): Amount & { isSure: boolean } {
  const { quantity, unit } = line;
  if (!line.hasAmount) return { quantity: null, unit: null, isSure: true };
  const isBacked = !parts || line.amounts.some((amount) => isSameAmount(amount, parts));
  const written = weighWritten(line, food?.portions ?? []);
  if ((line.isClear || written) && (isKnownFood || isBacked)) {
    return written ? { ...written, isSure: written.isSure && isBacked } : { quantity, unit, isSure: isBacked };
  }
  return parts?.quantity ? { quantity: parts.quantity, unit: parts.unit, isSure: false } : { quantity, unit, isSure: false };
}
