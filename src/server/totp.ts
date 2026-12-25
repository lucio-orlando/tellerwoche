import { Secret, TOTP } from "otpauth";
import { APP_NAME } from "@/app-name";

const STEP_SEC = 30;

const totp = (secret: string, label?: string) =>
  new TOTP({ issuer: APP_NAME, label, secret: Secret.fromBase32(secret), period: STEP_SEC, digits: 6 });

export const newTotpSecret = () => new Secret({ size: 20 }).base32;

/** The otpauth:// address that an authenticator app reads from a QR code. */
export const totpUri = (secret: string, email: string) => totp(secret, email).toString();

/** The 30-second step a code belongs to, or null if it is wrong. Clocks may differ by one step. */
export function matchTotpStep(secret: string, code: string): number | null {
  const now = Date.now();
  const delta = totp(secret).validate({ token: code, timestamp: now, window: 1 });
  return delta === null ? null : Math.floor(now / 1000 / STEP_SEC) + delta;
}
