import { and, desc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { recipeIngredient } from "@/db/schema/recipes";
import { inCan, MAX_WORDING_LENGTH, wordingOf } from "@/domain/food-words";
import { type ReadLine, readLine } from "@/domain/ingredient-line";
import { findCookedForms, isCookedFood } from "./cooked-foods";
import type { MemberCtx } from "./ctx";
import { confirmFoodName, findConfirmedNames, forgetFoodNames } from "./foods";
import type { Transaction } from "./session";

// What a household has taught the app about ingredient lines: which food a name means, and which lines
// need no amount. Never an amount, as "4 EL statt 2" was a wish for one recipe.

/** A can has a name of its own: "1 Dose Linsen" are cooked lentils, and say nothing about "250 g Linsen". */
const namesOf = ({ name, plainName, isCanned }: ReadLine): [name: string, plainName: string] =>
  isCanned ? [inCan(name), inCan(plainName)] : [name, plainName];

/**
 * Two more names for cold or cut rice. The first is the line itself: that "Reis, warm" was weighed dry says
 * nothing about "Reis, kalt". The second is for cooked rice, however the line puts it.
 */
const stateNamesOf = ({ wording, plainName, state, isCanned }: ReadLine): [written: string, cooked: string] | [] =>
  state && !isCanned ? [`${wording} as written`, `${plainName} ${state}`] : [];

/** For the name that stands in the line itself, never for what the AI called it. The last answer counts. */
export async function rememberFood(ctx: MemberCtx, originalLine: string, foodId: string, tx: Transaction): Promise<void> {
  const line = readLine(originalLine);
  if (!line.name) return;
  const names = await namesFor(line, foodId, tx);
  const outdated = stateNamesOf(line).filter((name) => !names.includes(name));
  if (outdated.length > 0) await forgetFoodNames(ctx, outdated, tx);
  for (const name of names) {
    if (name.length <= MAX_WORDING_LENGTH && wordingOf(name)) await confirmFoodName(ctx, name, foodId, tx);
  }
}

/** A cooked food says nothing about the plain name. One that could be cooked is remembered for this line as well. */
async function namesFor(line: ReadLine, foodId: string, tx: Transaction): Promise<string[]> {
  const [name] = namesOf(line);
  const [written, cookedName] = stateNamesOf(line);
  if (!written || !cookedName) return [name];
  if (await isCookedFood(foodId, tx)) return [written, cookedName];
  const cooked = (await findCookedForms([foodId], tx)).get(foodId);
  const canBeCooked = cooked && (line.state === "served" || line.state === "pulled" || cooked.boiledId !== null);
  return canBeCooked ? [name, written] : [name];
}

const allNamesOf = (line: ReadLine): string[] => [...stateNamesOf(line), ...namesOf(line)];

export type Memory = {
  /** What the name in the line means to the household, and whether somebody has said so for this very line. */
  foodOf(line: ReadLine): { foodId: string; isAsWritten: boolean } | undefined;
  /** How somebody answered the same line, if it has no amount and that is certain. */
  answerOf(originalLine: string): RememberedAnswer | undefined;
};
type RememberedAnswer = { status: "to_taste" | "ignored"; foodId: string | null };

export async function recall(ctx: MemberCtx, lines: Map<string, ReadLine>): Promise<Memory> {
  const withoutAmount = [...lines].filter(([, line]) => !line.hasAmount).map(([originalLine]) => originalLine);
  const [foods, answers] = await Promise.all([
    findConfirmedNames(ctx, [...lines.values()].flatMap(allNamesOf)),
    findAnswers(ctx, withoutAmount),
  ]);
  return {
    foodOf: (line) => {
      const name = allNamesOf(line).find((one) => foods.has(one));
      return name === undefined ? undefined : { foodId: foods.get(name)!, isAsWritten: name === stateNamesOf(line)[0] };
    },
    answerOf: (originalLine) => answers.get(originalLine),
  };
}

/** The last answers to these lines in any recipe, without those that ask for an amount. */
async function findAnswers(ctx: MemberCtx, originalLines: string[]): Promise<Map<string, RememberedAnswer>> {
  if (originalLines.length === 0) return new Map();
  const { originalLine, status, foodId, editedAt, id } = recipeIngredient;
  const rows = await db
    .selectDistinctOn([originalLine], { originalLine, status, foodId })
    .from(recipeIngredient)
    .where(
      and(
        eq(recipeIngredient.householdId, ctx.householdId),
        inArray(originalLine, originalLines),
        isNotNull(editedAt),
        ne(status, "unresolved"),
      ),
    )
    .orderBy(originalLine, desc(editedAt), id);
  return new Map(
    rows.flatMap((row) =>
      row.status === "to_taste" || row.status === "ignored" ? [[row.originalLine, { status: row.status, foodId: row.foodId }]] : [],
    ),
  );
}
