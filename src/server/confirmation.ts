import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { session, user } from "@/db/schema/auth";
import { person } from "@/db/schema/people";
import { codeInput, typedPasswordInput } from "./credentials";
import type { MemberCtx } from "./ctx";
import { ForbiddenError } from "./errors";
import { verifyPassword } from "./password";
import { confirmationLimits, reserveAttempt } from "./rate-limit";
import { spendSecondFactor } from "./second-factor";
import { recordEvent } from "./security-events";
import type { Transaction } from "./session";
import { type LockedUser, lockUser, lockUsers } from "./user-lock";

const VALID_MS = 5 * 60 * 1000;

/** The action needs `confirmIdentity` first, with a code if two-factor login is on. */
export class ConfirmationRequiredError extends Error {
  constructor(readonly needsCode = false) {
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
  const release = await reserveAttempt(confirmationLimits(ctx.userId), { userId: ctx.userId });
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
    await recordEvent(db, "confirmation_failed", { userId: ctx.userId });
    throw new ConfirmationFailedError();
  }
  await release();
}

/**
 * Runs a protected change, if the identity was confirmed. It first waits for other changes to this
 * login. If one of them was a password reset, or took away the person's access or role, nothing
 * happens any more, however long ago the page checked that. `alsoLock` names another user whose
 * login the change is about.
 */
export async function whenConfirmed<T>(
  ctx: MemberCtx,
  change: (tx: Transaction, user: LockedUser) => Promise<T>,
  { adminOnly = false, alsoLock }: { adminOnly?: boolean; alsoLock?: string } = {},
): Promise<T> {
  return db.transaction(async (tx) => {
    const locked = await (alsoLock ? lockUsers(tx, ctx.userId, alsoLock) : lockUser(tx, ctx.userId));
    const [confirmed] = await tx
      .select({ role: person.role })
      .from(session)
      .leftJoin(
        person,
        and(eq(person.id, ctx.personId), eq(person.householdId, ctx.householdId), eq(person.userId, session.userId)),
      )
      .where(
        and(
          eq(session.id, ctx.sessionId),
          eq(session.userId, ctx.userId),
          gt(session.expiresAt, new Date()),
          gt(session.confirmedAt, new Date(Date.now() - VALID_MS)),
        ),
      );
    if (!locked || !confirmed) throw new ConfirmationRequiredError(Boolean(locked?.totpEnabledAt));
    if (!confirmed.role || (adminOnly && confirmed.role !== "admin")) throw new ForbiddenError();
    return change(tx, locked);
  });
}
