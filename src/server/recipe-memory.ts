import { and, desc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { recipeIngredient } from "@/db/schema/recipes";
import { inCan, MAX_WORDING_LENGTH, wordingOf } from "@/domain/food-words";
import { type ReadLine, readLine } from "@/domain/ingredient-line";
import { findCookedForms, isCookedFood } from "./cooked-foods";
import type { MemberCtx } from "./ctx";
import { confirmFoodName, findConfirmedNames } from "./foods";
import type { Transaction } from "./session";

// What a household has taught the app about ingredient lines: which food a name means, and which lines
// need no amount. Never an amount, as "4 EL statt 2" was a wish for one recipe.

/** A can has a name of its own: "1 Dose Linsen" are cooked lentils, and say nothing about "250 g Linsen". */
const namesOf = ({ name, plainName, isCanned }: ReadLine): [name: string, plainName: string] =>
  isCanned ? [inCan(name), inCan(plainName)] : [name, plainName];

/** What cold or cut rice is called, however the line puts it: it is cooked, and says nothing about "250 g Reis". */
const servedNameOf = ({ plainName, state, isCanned }: ReadLine): string | null =>
  state && !isCanned ? `${plainName} ${state}` : null;

/** For the name that stands in the line itself, never for what the AI called it. The last answer counts. */
export async function rememberFood(ctx: MemberCtx, originalLine: string, foodId: string, tx: Transaction): Promise<void> {
  const line = readLine(originalLine);
  if (!line.name) return;
  for (const name of await namesFor(line, foodId, tx)) {
    if (name.length <= MAX_WORDING_LENGTH && wordingOf(name)) await confirmFoodName(ctx, name, foodId, tx);
  }
}

/** A cooked food is only what the line calls served. One that could be cooked is that too, so nobody asks again. */
async function namesFor(line: ReadLine, foodId: string, tx: Transaction): Promise<string[]> {
  const [name] = namesOf(line);
  const served = servedNameOf(line);
  if (!served) return [name];
  if (await isCookedFood(foodId, tx)) return [served];
  const cooked = (await findCookedForms([foodId], tx)).get(foodId);
  return cooked && (line.state !== "worked" || cooked.boiledId !== null) ? [name, served] : [name];
}

const allNamesOf = (line: ReadLine): string[] => [servedNameOf(line) ?? [], namesOf(line)].flat();

export type Memory = {
  /** What the name in the line means to the household, and whether somebody has said so for cold or cut food. */
  foodOf(line: ReadLine): { foodId: string; isServed: boolean } | undefined;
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
      return name === undefined ? undefined : { foodId: foods.get(name)!, isServed: name === servedNameOf(line) };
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
