import { Secret, TOTP } from "otpauth";

/** What an authenticator app would show now for a secret that was typed into it. */
export const totpCode = (secret: string) => new TOTP({ secret: Secret.fromBase32(secret.replaceAll(" ", "")) }).generate();
