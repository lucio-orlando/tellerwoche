import { hash, parseOptions, verify } from "@node-rs/argon2";
import { dictionary } from "@zxcvbn-ts/language-common";
import { APP_NAME } from "@/app-name";

// Argon2id is the library's default. About 55 ms on an Apple M4, so still quick on a small server.
const COST = { memoryCost: 64 * 1024, timeCost: 3, parallelism: 1 };

// Each hash needs 64 MiB, so a flood of logins must not start any number of them.
const MAX_RUNNING = 2;
const MAX_WAITING = 20;
let running = 0;
const waiting: (() => void)[] = [];

export class BusyError extends Error {
  constructor() {
    super("Too many password checks at once");
  }
}

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running < MAX_RUNNING) running++;
  else if (waiting.length < MAX_WAITING) await new Promise<void>((resolve) => waiting.push(resolve));
  else throw new BusyError();
  try {
    return await work();
  } finally {
    // The place passes straight to the next in line, so `running` only drops when nobody waits.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

export const hashPassword = (password: string) => inTurn(() => hash(password, COST));

// The hash of a random value nobody knows, with the same cost as real ones.
const NO_PASSWORD =
  "$argon2id$v=19$m=65536,t=3,p=1$XjHSqZpAPd6gVTu5hODokw$xBqsFH2qH28z9SM0nMiQ/keqmy1ZYWiZdZxHasX7gpE";

/**
 * Without a hash, or with one that cannot be read, it takes as long and fails, so the time does not reveal which emails
 * exist. After a break-in, the README replaces all hashes with something unreadable.
 */
export async function verifyPassword(passwordHash: string | undefined, password: string): Promise<boolean> {
  return inTurn(async () => {
    if (passwordHash !== undefined) {
      try {
        return await verify(passwordHash, password);
      } catch {
        // Nothing was calculated yet.
      }
    }
    await verify(NO_PASSWORD, password);
    return false;
  });
}

export function needsRehash(passwordHash: string): boolean {
  const { memoryCost, timeCost, parallelism } = parseOptions(passwordHash);
  return memoryCost !== COST.memoryCost || timeCost !== COST.timeCost || parallelism !== COST.parallelism;
}

/** The password is too common, or built from the person's email address or the app's name. */
export class WeakPasswordError extends Error {
  constructor() {
    super("The password is too easy to guess");
  }
}

let common: Set<string> | undefined;
const SEQUENCES = [
  "01234567890123456789",
  "abcdefghijklmnopqrstuvwxyz",
  "qwertzuiopasdfghjklyxcvbnm",
  "qwertyuiopasdfghjklzxcvbnm",
].flatMap((sequence) => [sequence, [...sequence].reverse().join("")]);

/** Refuses what guessers try first. Checked locally, so no password leaves the server. */
export function assertStrongPassword(password: string, email: string): void {
  common ??= new Set(dictionary["passwords-common"]);
  const lower = password.toLowerCase();
  const emailName = email.split("@")[0]!.toLowerCase();
  const personal = [emailName, APP_NAME.toLowerCase()].filter((word) => word.length >= 4);

  // A common word stays common when it is repeated, or has digits and signs around it.
  const unit = lower.replace(/^(.+?)\1+$/, "$1");
  const word = lower.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").replace(/^(.+?)\1+$/, "$1");
  const weak =
    [lower, unit, word].some((candidate) => common!.has(candidate)) ||
    unit.length < 4 ||
    (word.length < 4 && new Set(lower).size < 8) ||
    SEQUENCES.some((sequence) => sequence.includes(unit)) ||
    personal.some((part) => lower.includes(part));
  if (weak) throw new WeakPasswordError();
}
