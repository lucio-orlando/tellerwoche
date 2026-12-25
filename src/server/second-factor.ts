import { and, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { user } from "@/db/schema/auth";
import { keysFor } from "./keys";
import { recoveryCodeHashes } from "./recovery-codes";
import { open, seal } from "./secret-box";
import type { Transaction } from "./session";
import { matchTotpStep } from "./totp";

/**
 * Checks a code from the authenticator app or a recovery code, and uses it up. The writes are
 * conditional, so of two simultaneous uses of one code only one passes.
 */
export async function spendSecondFactor(
  tx: Transaction,
  userId: string,
  input: string,
): Promise<"totp" | "recovery" | null> {
  const code = input.replace(/\s/g, "");
  return /^\d{6}$/.test(code) ? spendTotp(tx, userId, code) : spendRecoveryCode(tx, userId, code);
}

async function spendTotp(tx: Transaction, userId: string, code: string): Promise<"totp" | null> {
  const [found] = await tx
    .select({ totpSecret: user.totpSecret })
    .from(user)
    .where(and(eq(user.id, userId), isNotNull(user.totpEnabledAt)))
    // Two-factor login could otherwise be set up anew before the old secret is written back.
    .for("update");
  const secret = openTotpSecret(found?.totpSecret);
  const step = secret && matchTotpStep(secret, code);
  if (!step) return null;
  const used = await tx
    .update(user)
    // Encrypting it anew moves it to the current key after AUTH_SECRET was replaced.
    .set({ totpLastStep: step, totpSecret: seal(secret, keysFor("totp-secret")[0]) })
    .where(and(eq(user.id, userId), or(isNull(user.totpLastStep), lt(user.totpLastStep, step))))
    .returning({ id: user.id });
  return used.length > 0 ? "totp" : null;
}

async function spendRecoveryCode(tx: Transaction, userId: string, code: string): Promise<"recovery" | null> {
  for (const hash of recoveryCodeHashes(code)) {
    const used = await tx
      .update(user)
      .set({ recoveryCodes: sql`array_remove(${user.recoveryCodes}, ${hash})` })
      .where(and(eq(user.id, userId), isNotNull(user.totpEnabledAt), sql`${hash} = any(${user.recoveryCodes})`))
      .returning({ id: user.id });
    if (used.length > 0) return "recovery";
  }
  return null;
}

export function openTotpSecret(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  for (const key of keysFor("totp-secret")) {
    const secret = open(sealed, key);
    if (secret) return secret;
  }
  console.error("A two-factor secret cannot be decrypted. Was AUTH_SECRET replaced without AUTH_SECRET_PREVIOUS?");
  return null;
}
