import { z } from "zod";

export const nameInput = z.string().trim().min(1).max(100);
export const emailInput = z.string().trim().toLowerCase().max(254).pipe(z.email());
/** For choosing a password. `assertStrongPassword` checks the rest. */
export const passwordInput = z.string().min(12).max(128);
/** For typing an existing one. The upper limit keeps hashing cheap. */
export const typedPasswordInput = z.string().max(128);
export const codeInput = z.string().trim().max(20);
