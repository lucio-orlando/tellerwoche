import { z } from "zod";

export const nameInput = z.string().trim().min(1).max(100);
export const emailInput = z.string().trim().toLowerCase().max(254).pipe(z.email());
// Keyboards write umlauts in different ways. This makes them the same before counting and hashing.
const anyPassword = z.string().normalize("NFKC");
/** For choosing a password. `assertStrongPassword` checks the rest. */
export const passwordInput = anyPassword.min(12).max(128);
/** For typing an existing one. The upper limit keeps hashing cheap. */
export const typedPasswordInput = anyPassword.max(128);
export const codeInput = z.string().trim().max(20);
