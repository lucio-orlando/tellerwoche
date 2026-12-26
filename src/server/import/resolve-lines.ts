import { isBackedBy } from "@/domain/ingredient-line";
import { AiLimitError, AiUnavailableError } from "../ai/errors";
import type { RecipeAi, SplitLine } from "../ai/provider";
import type { MemberCtx } from "../ctx";
import { type Match, matchFood } from "../foods";
import { findAnswers, type NewLine } from "../recipes";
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

/**
 * Turns the lines of a recipe into ingredients, in their order: with what the household has answered for
 * the same line before, then with the parts that are known, and the rest with one request to the AI.
 * If that fails, `error` says why, and the lines stay open for a person.
 */
export async function resolveLines(
  ctx: MemberCtx,
  originalLines: string[],
  ai: RecipeAi | null,
  known: KnownParts = new Map(),
): Promise<{ lines: NewLine[]; error?: unknown }> {
  const answers = await findAnswers(ctx, [...new Set(originalLines)]);
  const unread = originalLines
    .map((text, index) => ({ index, text }))
    .filter(({ index, text }) => !answers.has(text) && !known.has(index));
  const parts = new Map(known);
  let error: unknown;
  try {
    if (unread.length > 0 && !ai) throw new AiOffError();
    for (const line of unread.length > 0 ? await ai!.splitLines(unread) : []) parts.set(line.index, line);
  } catch (reason) {
    aiProblemOf(reason);
    error = reason;
  }
  const lines = await Promise.all(
    originalLines.map(async (text, index) => answers.get(text) ?? (await toLine(ctx, text, parts.get(index)))),
  );
  return { lines, error };
}

async function toLine(ctx: MemberCtx, originalLine: string, parts: SplitLine | undefined): Promise<NewLine> {
  const { quantity = null, unit = null, foodName = null, note = null, kind = "food" } = parts ?? {};
  const line = { originalLine, quantity, unit, foodWord: foodName, note };
  if (kind === "not_food") {
    return { ...line, foodWord: null, foodId: null, status: "ignored", uncertain: isDoubtful(line, null) };
  }
  const match = foodName ? await inTurn(() => matchFood(ctx, foodName)) : null;
  if (!match && kind === "food") return { ...line, foodId: null, status: "unresolved", uncertain: false };
  const status = kind === "food" ? "ok" : "to_taste";
  return { ...line, foodId: match?.foodId ?? null, status, uncertain: isDoubtful(line, match) };
}

/**
 * Whether a person has to look at it: if the food is only similar, or the AI read something that does
 * not stand in the line. Leaving out a line with an amount is doubtful too, as nobody would miss it.
 */
function isDoubtful(line: Pick<NewLine, "originalLine" | "quantity" | "unit" | "foodWord">, match: Match): boolean {
  if (match?.confidence === "fuzzy") return true;
  const foodName = match?.confidence === "exact" ? (line.foodWord ?? "") : "";
  return !isBackedBy(line.originalLine, { ...line, foodName });
}
