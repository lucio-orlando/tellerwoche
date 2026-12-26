import { asc, eq } from "drizzle-orm";
import { vi } from "vitest";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { stockChange } from "@/db/schema/stock";
import { timeInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { getStock } from "@/server/stock";

/** Sets the clock of the app to a time in Zurich. */
export function clock(date: string, time: string): Date {
  const now = timeInZurich(date, time);
  vi.setSystemTime(now);
  return now;
}

/** The ledger as it is stored, in the order in which it was written. */
export const ledgerOf = (ctx: MemberCtx) =>
  db.select().from(stockChange).where(eq(stockChange.householdId, ctx.householdId)).orderBy(asc(stockChange.seq));

export async function gramsOf(ctx: MemberCtx, foodId: string): Promise<number> {
  return (await getStock(ctx, [foodId])).get(foodId)!.grams;
}

/** Without going through the app, which would settle the meal first. */
export async function storedMeal(id: string) {
  const [found] = await db.select().from(plannedMeal).where(eq(plannedMeal.id, id));
  return found;
}
