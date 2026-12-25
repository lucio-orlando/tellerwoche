import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import type { MemberCtx } from "./ctx";

export async function householdName(ctx: MemberCtx): Promise<string> {
  const [found] = await db.select({ name: household.name }).from(household).where(eq(household.id, ctx.householdId));
  return found!.name;
}
