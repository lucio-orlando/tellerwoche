import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { session, user } from "@/db/schema/auth";
import { codeInput, typedPasswordInput } from "./credentials";
import type { MemberCtx } from "./ctx";
import { verifyPassword } from "./password";
import { reserveUserAttempt } from "./rate-limit";
import { spendSecondFactor } from "./second-factor";
import { recordEvent } from "./security-events";
import type { Transaction } from "./session";

const VALID_MS = 5 * 60 * 1000;

/** The action needs `confirmIdentity` first. */
export class ConfirmationRequiredError extends Error {
  constructor() {
    super("Confirm your identity first");
  }
}

/** The password or the code was wrong. */
export class ConfirmationFailedError extends Error {
  constructor() {
    super("Wrong password or code");
  }
}

const confirmationInput = z.object({ password: typedPasswordInput, code: codeInput.optional() });

/**
 * Protects actions that could take over an account or let others in, in case somebody else gets
 * hold of a signed-in device. It lasts 5 minutes in this session, and a login counts as well.
 */
export async function confirmIdentity(ctx: MemberCtx, input: z.input<typeof confirmationInput>): Promise<void> {
  const { password, code } = confirmationInput.parse(input);
  const release = await reserveUserAttempt("confirmation", ctx.userId);
  const [found] = await db
    .select({ passwordHash: user.passwordHash, totpEnabledAt: user.totpEnabledAt })
    .from(user)
    .where(eq(user.id, ctx.userId));

  const confirmed =
    (await verifyPassword(found?.passwordHash, password)) &&
    (await db.transaction(async (tx) => {
      if (found?.totpEnabledAt && !(await spendSecondFactor(tx, ctx.userId, code ?? ""))) return false;
      await tx.update(session).set({ confirmedAt: new Date() }).where(eq(session.id, ctx.sessionId));
      return true;
    }));
  if (!confirmed) {
    await recordEvent("confirmation_failed", { userId: ctx.userId });
    throw new ConfirmationFailedError();
  }
  await release();
}

/**
 * Runs a protected change, if the identity was confirmed. Locking the user first makes it wait for a
 * password reset under way, which ends the sessions: a stolen one can then change nothing any more.
 */
export async function whenConfirmed<T>(ctx: MemberCtx, change: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, ctx.userId)).for("update");
    const [confirmed] = await tx
      .select({ id: session.id })
      .from(session)
      .where(
        and(
          eq(session.id, ctx.sessionId),
          eq(session.userId, ctx.userId),
          gt(session.expiresAt, new Date()),
          gt(session.confirmedAt, new Date(Date.now() - VALID_MS)),
        ),
      );
    if (!confirmed) throw new ConfirmationRequiredError();
    return change(tx);
  });
}
