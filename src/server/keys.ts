import { hkdfSync } from "node:crypto";
import { env } from "@/env";

type Purpose = "access-token" | "refresh-token" | "totp-secret" | "recovery-code" | "two-factor-later" | "known-device";

/**
 * Separate keys for each purpose, derived from AUTH_SECRET. The first one signs and encrypts.
 * A second one, from AUTH_SECRET_PREVIOUS, is only accepted, so the secret can be replaced.
 */
export function keysFor(purpose: Purpose): [Buffer, ...Buffer[]] {
  const derive = (secret: string) =>
    Buffer.from(hkdfSync("sha256", secret, "", `tellerwoche/${purpose}`, 32));
  return [derive(env.AUTH_SECRET), ...(env.AUTH_SECRET_PREVIOUS ? [derive(env.AUTH_SECRET_PREVIOUS)] : [])];
}
