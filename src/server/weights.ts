import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { weight } from "@/db/schema/weight";
import { todayInZurich } from "@/domain/dates";
import { FIRST_DAY, MAX_WEIGHT, MIN_WEIGHT, type Weighing, WEIGHT_STEP } from "@/domain/weight";
import type { MemberCtx } from "./ctx";
import { ConflictError, ForbiddenError } from "./errors";
import type { Transaction } from "./session";
import { lockUser } from "./user-lock";

// A weight is for the eyes of its person only, also not for those of administrators. So nothing here takes the ID
// of a person, and nothing outside of this file reads the table. Without a login there are no weights: the
// database deletes them together with it, see src/db/schema/weight.ts.

const weightInput = z.int().min(MIN_WEIGHT).max(MAX_WEIGHT).multipleOf(WEIGHT_STEP).nullable();
const changeInput = z.object({
  day: z.iso.date({ abort: true }).refine((day) => day >= FIRST_DAY && day <= todayInZurich()),
  weight: weightInput,
  seen: weightInput.optional(),
});
export type WeightChange = z.input<typeof changeInput>;

/** All of the member's own, the newest first. */
export async function getWeights(ctx: MemberCtx): Promise<Weighing[]> {
  return db.select({ day: weight.day, weight: weight.grams }).from(weight).where(isOwn(ctx)).orderBy(desc(weight.day));
}

/**
 * Sets the member's weight on a day, or deletes it with null, and answers what stood there before. To take a
 * change back, send that answer with `seen`, which is what has to stand there: if it was changed again since, it
 * is a `ConflictError`. All of it can be sent again when the answer was lost.
 */
export async function setWeight(ctx: MemberCtx, change: WeightChange): Promise<number | null> {
  const { day, weight: wanted, seen } = changeInput.parse(change);
  return changeOwn(ctx, async (tx) => {
    const isThisDay = and(isOwn(ctx), eq(weight.day, day));
    const [stored] = await tx.select({ grams: weight.grams }).from(weight).where(isThisDay);
    const before = stored?.grams ?? null;
    if (before === wanted) return before;
    if (seen !== undefined && before !== seen) throw new ConflictError();
    if (wanted === null) await tx.delete(weight).where(isThisDay);
    else if (stored) await tx.update(weight).set({ grams: wanted }).where(isThisDay);
    else await tx.insert(weight).values({ householdId: ctx.householdId, personId: ctx.personId, userId: ctx.userId, day, grams: wanted });
    return before;
  });
}

export async function deleteAllWeights(ctx: MemberCtx): Promise<void> {
  await changeOwn(ctx, (tx) => tx.delete(weight).where(isOwn(ctx)));
}

/** One change of a member at a time, whatever phone it comes from, and none once their login is being removed. */
async function changeOwn<T>(ctx: MemberCtx, change: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    if (!(await lockUser(tx, ctx.userId))) throw new ForbiddenError();
    return change(tx);
  });
}

const isOwn = (ctx: MemberCtx) =>
  and(eq(weight.householdId, ctx.householdId), eq(weight.personId, ctx.personId), eq(weight.userId, ctx.userId));
