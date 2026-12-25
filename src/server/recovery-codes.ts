import { createHmac, randomInt } from "node:crypto";
import { keysFor } from "./keys";

// Without 0, 1, l and o, which are easily confused.
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const COUNT = 10;

const digest = (code: string, key: Buffer) => createHmac("sha256", key).update(code).digest("hex");

/** Ten codes shaped xxxxx-xxxxx, and the keyed hashes to store in their place. */
export function newRecoveryCodes(): { codes: string[]; hashes: string[] } {
  const group = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  const codes = Array.from({ length: COUNT }, () => `${group()}-${group()}`);
  const [key] = keysFor("recovery-code");
  return { codes, hashes: codes.map((code) => digest(code, key)) };
}

/** The hashes under which a typed code may be stored: one for each accepted key. */
export function recoveryCodeHashes(input: string): string[] {
  const compact = input.toLowerCase().replace(/[^a-z0-9]/g, "");
  const code = `${compact.slice(0, 5)}-${compact.slice(5)}`;
  return keysFor("recovery-code").map((key) => digest(code, key));
}
