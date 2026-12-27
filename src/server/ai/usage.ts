import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { aiRequests, aiUsage } from "@/db/schema/ai";
import { MICRO_USD } from "@/domain/ai-cost";
import { startOfNextDay, startOfNextMonth, todayInZurich } from "@/domain/dates";
import { env } from "@/env";
import type { MemberCtx } from "../ctx";
import { assertAdmin, describeError } from "../errors";
import { AiLimitError } from "./errors";

/** Replaces what was reserved for a request by what it cost, in millionths of a dollar. Only the first call counts. */
export type Settle = (microUsd: number) => Promise<void>;

const monthOf = (date: Date) => todayInZurich(date).slice(0, 7);
const monthlyLimit = () => Math.floor(env.AI_MONTHLY_LIMIT_USD * MICRO_USD);

/**
 * Counts a request with the most it can cost, before it is sent, or throws if a limit does not allow it.
 * Without settlement, for example after a crash, it stays counted like this.
 *
 * Both limits are checked and counted in a single statement, which locks the month first. Simultaneous
 * requests therefore pass one after the other and see each other's reservations.
 *
 * `isCatchUp` leaves out the day: an administrator has seen the cost of all of them together and said yes.
 */
export async function reserve({ personId }: MemberCtx, microUsd: number, { isCatchUp = false } = {}): Promise<Settle> {
  const now = new Date();
  const month = monthOf(now);
  const limit = sql`${monthlyLimit()}::bigint`;
  // The transaction takes the money back if the day does not allow the request.
  await db.transaction(async (tx) => {
    const [passed] = await tx.execute<{ month: boolean; day: boolean }>(sql`
      with passed_month as (
        insert into ${aiUsage} (month, micro_usd)
        select ${month}, ${microUsd}::bigint where ${microUsd}::bigint <= ${limit}
        on conflict (month) do update set micro_usd = ${aiUsage.microUsd} + excluded.micro_usd
          where ${aiUsage.microUsd} + excluded.micro_usd <= ${limit}
        returning 1
      ), passed_day as (
        insert into ${aiRequests} (person_id, day, count)
        select ${personId}::uuid, ${todayInZurich(now)}::date, 1 from passed_month where not ${isCatchUp}::boolean
        on conflict (person_id, day) do update set count = ${aiRequests.count} + 1
          where ${aiRequests.count} < ${env.AI_DAILY_REQUESTS}
        returning 1
      )
      select exists (select from passed_month) as month, exists (select from passed_day) as day`);
    if (!passed?.month) throw new AiLimitError("month", startOfNextMonth(now));
    if (!passed.day && !isCatchUp) throw new AiLimitError("day", startOfNextDay(now));
  });

  let isSettled = false;
  return async (actual) => {
    if (isSettled) return;
    isSettled = true;
    if (actual > microUsd) {
      console.error(`An AI request cost ${actual} millionths of a dollar, but only ${microUsd} were reserved`);
    }
    try {
      if (!(actual >= 0)) throw new Error("its real cost is unknown");
      // The month of the reservation, which may be over by now.
      await db
        .update(aiUsage)
        .set({ microUsd: sql`${aiUsage.microUsd} + ${actual - microUsd}` })
        .where(eq(aiUsage.month, month));
    } catch (error) {
      // The answer is there and paid for, so it must not get lost.
      console.error("An AI request stays counted with its highest cost:", describeError(error));
    }
  };
}

/** Whether AI is on, and what it cost the whole installation this month. Running requests count with their highest cost. */
export async function getAiUsage(ctx: MemberCtx) {
  assertAdmin(ctx);
  const now = new Date();
  const [row] = await db.select().from(aiUsage).where(eq(aiUsage.month, monthOf(now)));
  return {
    isOn: env.ANTHROPIC_API_KEY !== undefined,
    usedMicroUsd: row?.microUsd ?? 0,
    limitMicroUsd: monthlyLimit(),
    until: startOfNextMonth(now),
    requestsPerDay: env.AI_DAILY_REQUESTS,
  };
}
