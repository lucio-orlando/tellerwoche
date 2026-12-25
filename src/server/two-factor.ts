import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { whenConfirmed } from "./confirmation";
import { codeInput } from "./credentials";
import type { MemberCtx } from "./ctx";
import { InvalidCodeError } from "./errors";
import { keysFor } from "./keys";
import { reserveUserAttempt } from "./rate-limit";
import { newRecoveryCodes } from "./recovery-codes";
import { seal } from "./secret-box";
import { recordEvent } from "./security-events";
import { openTotpSecret } from "./second-factor";
import { endSessions } from "./session";
import { matchTotpStep, newTotpSecret, totpUri } from "./totp";

/** Two-factor login is already on, or was never started. */
export class TwoFactorStateError extends Error {
  constructor() {
    super("Two-factor login is not in the expected state");
  }
}

/** Creates a secret for an authenticator app. It takes effect with `confirmTwoFactor`. */
export async function startTwoFactor(ctx: MemberCtx): Promise<{ uri: string; secret: string }> {
  const secret = newTotpSecret();
  const [updated] = await whenConfirmed(ctx, (tx) =>
    tx
      .update(user)
      .set({ totpSecret: seal(secret, keysFor("totp-secret")[0]), totpLastStep: null })
      .where(and(eq(user.id, ctx.userId), isNull(user.totpEnabledAt)))
      .returning({ email: user.email }),
  );
  if (!updated) throw new TwoFactorStateError();
  return { uri: totpUri(secret, updated.email), secret };
}

/** Turns two-factor login on with a first code, and returns the recovery codes. They are shown only once. */
export async function confirmTwoFactor(ctx: MemberCtx, input: { code: string }): Promise<{ recoveryCodes: string[] }> {
  const code = codeInput.parse(input.code).replace(/\s/g, "");
  const release = await reserveUserAttempt("code", ctx.userId);
  const { codes, hashes } = newRecoveryCodes();
  await db.transaction(async (tx) => {
    const [pending] = await tx
      .select({ totpSecret: user.totpSecret })
      .from(user)
      .where(and(eq(user.id, ctx.userId), isNull(user.totpEnabledAt), isNotNull(user.totpSecret)))
      .for("update");
    if (!pending) throw new TwoFactorStateError();
    const secret = openTotpSecret(pending.totpSecret);
    const step = secret && matchTotpStep(secret, code);
    if (!step) throw new InvalidCodeError();
    await tx
      .update(user)
      .set({ totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: hashes })
      .where(eq(user.id, ctx.userId));
    await endSessions(tx, ctx.userId, ctx.sessionId);
  });
  await release();
  await recordEvent("two_factor_enabled", { userId: ctx.userId });
  return { recoveryCodes: codes };
}

/** Turns two-factor login off. The confirmation it needs includes a code. */
export async function disableTwoFactor(ctx: MemberCtx): Promise<void> {
  await whenConfirmed(ctx, async (tx) => {
    await tx.update(user).set(TWO_FACTOR_OFF).where(eq(user.id, ctx.userId));
    await endSessions(tx, ctx.userId, ctx.sessionId);
  });
  await recordEvent("two_factor_disabled", { userId: ctx.userId });
}

export const TWO_FACTOR_OFF = { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] };

/** Replaces all recovery codes. */
export async function renewRecoveryCodes(ctx: MemberCtx): Promise<{ recoveryCodes: string[] }> {
  const { codes, hashes } = newRecoveryCodes();
  const updated = await whenConfirmed(ctx, (tx) =>
    tx
      .update(user)
      .set({ recoveryCodes: hashes })
      .where(and(eq(user.id, ctx.userId), isNotNull(user.totpEnabledAt)))
      .returning({ id: user.id }),
  );
  if (updated.length === 0) throw new TwoFactorStateError();
  await recordEvent("recovery_codes_renewed", { userId: ctx.userId });
  return { recoveryCodes: codes };
}
