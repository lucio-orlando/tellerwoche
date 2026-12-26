import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { whenConfirmed } from "./confirmation";
import { codeInput } from "./credentials";
import type { MemberCtx } from "./ctx";
import { InvalidCodeError } from "./errors";
import { keysFor } from "./keys";
import { rememberDevice } from "./known-devices";
import { reserveAttempt, setupLimits } from "./rate-limit";
import { newRecoveryCodes } from "./recovery-codes";
import { seal } from "./secret-box";
import { recordEvent } from "./security-events";
import { openTotpSecret } from "./second-factor";
import { endSessions, type Transaction } from "./session";
import { matchTotpStep, newTotpSecret, totpUri } from "./totp";
import type { LockedUser } from "./user-lock";

/** An authenticator app has to be set up within this time. */
const SETUP_MS = 15 * 60 * 1000;

/** Two-factor login is already on, or was not started within the last 15 minutes. */
export class TwoFactorStateError extends Error {
  constructor() {
    super("Two-factor login is not in the expected state");
  }
}

/** `wasRemoved` tells of an administrator who turned it off, until the person has seen that. */
export type TwoFactor = { isOn: boolean; wasRemoved: boolean; recoveryCodesLeft: number };

export async function getTwoFactor(ctx: MemberCtx): Promise<TwoFactor> {
  const [found] = await db
    .select({ enabledAt: user.totpEnabledAt, removedAt: user.totpRemovedAt, recoveryCodes: user.recoveryCodes })
    .from(user)
    .where(eq(user.id, ctx.userId));
  const { enabledAt, removedAt, recoveryCodes } = found!;
  return { isOn: enabledAt !== null, wasRemoved: removedAt !== null, recoveryCodesLeft: recoveryCodes.length };
}

export async function dismissTwoFactorNotice(ctx: MemberCtx): Promise<void> {
  await db.update(user).set({ totpRemovedAt: null }).where(eq(user.id, ctx.userId));
}

/** Creates a secret for an authenticator app. It takes effect with `confirmTwoFactor`. */
export async function startTwoFactor(ctx: MemberCtx): Promise<{ uri: string; secret: string }> {
  const secret = newTotpSecret();
  const [updated] = await whenConfirmed(ctx, (tx) =>
    tx
      .update(user)
      .set({ totpSecret: seal(secret, keysFor("totp-secret")[0]), totpStartedAt: new Date(), totpLastStep: null })
      .where(and(eq(user.id, ctx.userId), isNull(user.totpEnabledAt)))
      .returning({ email: user.email }),
  );
  if (!updated) throw new TwoFactorStateError();
  return { uri: totpUri(secret, updated.email), secret };
}

/**
 * Turns two-factor login on with a first code, and returns the recovery codes. They are shown only once. `device` is the
 * cookie with which this browser stays known, see known-devices.ts.
 */
export async function confirmTwoFactor(
  ctx: MemberCtx,
  input: { code: string },
  devices?: string,
): Promise<{ recoveryCodes: string[]; device: string }> {
  const code = codeInput.parse(input.code).replace(/\s/g, "");
  const release = await reserveAttempt(setupLimits(ctx.userId), { userId: ctx.userId });
  const { codes, hashes } = newRecoveryCodes();
  const turnOn = async (tx: Transaction, locked: LockedUser) => {
    const { totpSecret, totpStartedAt, totpEnabledAt } = locked;
    const pending = !totpEnabledAt && totpStartedAt && Date.now() - totpStartedAt.getTime() <= SETUP_MS;
    if (!pending) throw new TwoFactorStateError();
    const secret = openTotpSecret(totpSecret);
    const step = secret && matchTotpStep(secret, code);
    if (!step) throw new InvalidCodeError();
    const now = new Date();
    await tx
      .update(user)
      .set({
        totpEnabledAt: now,
        totpStartedAt: null,
        totpRemovedAt: null,
        totpLastStep: step,
        recoveryCodes: hashes,
      })
      .where(eq(user.id, ctx.userId));
    await endSessions(tx, ctx.userId, ctx.sessionId);
    await recordEvent(tx, "two_factor_enabled", { userId: ctx.userId });
    return rememberDevice(devices, { ...locked, totpEnabledAt: now });
  };
  let device: string;
  try {
    device = await whenConfirmed(ctx, turnOn);
  } catch (error) {
    // Only wrong codes count.
    if (!(error instanceof InvalidCodeError)) await release();
    throw error;
  }
  await release();
  return { recoveryCodes: codes, device };
}

/** Turns two-factor login off. The confirmation it needs includes a code. Returns the cookie for this browser as well. */
export async function disableTwoFactor(ctx: MemberCtx, devices?: string): Promise<string> {
  return whenConfirmed(ctx, async (tx, locked) => {
    await tx.update(user).set(TWO_FACTOR_OFF).where(eq(user.id, ctx.userId));
    await endSessions(tx, ctx.userId, ctx.sessionId);
    await recordEvent(tx, "two_factor_disabled", { userId: ctx.userId });
    return rememberDevice(devices, { ...locked, totpEnabledAt: null });
  });
}

export const TWO_FACTOR_OFF = {
  totpSecret: null,
  totpStartedAt: null,
  totpEnabledAt: null,
  totpLastStep: null,
  recoveryCodes: [],
};

/** Replaces all recovery codes. */
export async function renewRecoveryCodes(ctx: MemberCtx): Promise<{ recoveryCodes: string[] }> {
  const { codes, hashes } = newRecoveryCodes();
  await whenConfirmed(ctx, async (tx) => {
    const updated = await tx
      .update(user)
      .set({ recoveryCodes: hashes })
      .where(and(eq(user.id, ctx.userId), isNotNull(user.totpEnabledAt)))
      .returning({ id: user.id });
    if (updated.length === 0) throw new TwoFactorStateError();
    await recordEvent(tx, "recovery_codes_renewed", { userId: ctx.userId });
  });
  return { recoveryCodes: codes };
}
