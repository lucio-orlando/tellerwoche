import { Secret, TOTP } from "otpauth";

/** What an authenticator app would show for a secret that was typed into it, now or at another time. */
export const totpCode = (secret: string, timestamp = Date.now()) =>
  new TOTP({ secret: Secret.fromBase32(secret.replaceAll(" ", "")) }).generate({ timestamp });
