import { and, eq, gt } from "drizzle-orm";
import { db, type Transaction } from "@/db/client";
import { loginChallenge } from "@/db/schema/auth";
import { rateLimit } from "@/db/schema/security";
import type { MemberCtx } from "./ctx";
import { lockUser } from "./locks";
import { queueMail } from "./mail/queue";

// Many wrong codes after the right password mean that somebody else seems to know it. The owner is told until there
// is a new one, or until they put the notice away. It is a row beside the counts of attempts, as it is of the same
// kind: something that has happened lately, and that is forgotten by itself.

/** As long as the events that tell more about it. */
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

const keyOf = (userId: string) => `notice:password-known:${userId}`;

/** `challengeHash` names the login that had the last wrong code. A new password ends it, and then there is no news. */
export async function notePasswordKnown(userId: string, challengeHash: string): Promise<void> {
  const now = new Date();
  await db.transaction(async (tx) => {
    // A change of the password holds the same lock.
    await lockUser(tx, userId);
    const pending = await tx.$count(loginChallenge, eq(loginChallenge.tokenHash, challengeHash));
    if (pending === 0) return;
    const expiresAt = new Date(now.getTime() + KEEP_MS);
    await tx
      .insert(rateLimit)
      .values({ key: keyOf(userId), attempts: [now], expiresAt })
      .onConflictDoUpdate({ target: rateLimit.key, set: { attempts: [now], expiresAt } });
    await queueMail(tx, "password_known", [userId], { at: now });
  });
}

export async function getPasswordNotice(ctx: MemberCtx): Promise<boolean> {
  return (await db.$count(rateLimit, and(eq(rateLimit.key, keyOf(ctx.userId)), gt(rateLimit.expiresAt, new Date())))) > 0;
}

export const dismissPasswordNotice = (ctx: MemberCtx): Promise<void> => forgetPasswordNotice(db, ctx.userId);

export async function forgetPasswordNotice(tx: Pick<Transaction, "delete">, userId: string): Promise<void> {
  await tx.delete(rateLimit).where(eq(rateLimit.key, keyOf(userId)));
}
