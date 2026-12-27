import { createHmac, randomBytes } from "node:crypto";
import { keysFor } from "./keys";
import { open, seal } from "./secret-box";

// A browser in which somebody has signed in completely keeps a proof of that. It lets nobody in and replaces neither
// the password nor the code. It only gives this browser a count of its own for wrong attempts, so that strangers
// cannot use up the attempts of the owner. Whoever copies it gets that one count and nothing more. Once it is used up,
// the browser has the same attempts as any other.

export const KNOWN_DEVICE_SEC = 365 * 24 * 60 * 60;

/** What a proof is bound to. When any of it changes, all proofs from before are worthless. */
type Login = { id: string; passwordHash: string; totpEnabledAt: Date | null };

/** An unknown email takes the same work as a real one. Nobody ever gets a proof for this. */
const NOBODY: Login = { id: "00000000-0000-0000-0000-000000000000", passwordHash: "-".repeat(97), totpEnabledAt: null };

/** People who share a browser are all known there. The most recent come first. */
const MAX_PROOFS = 8;
const proofsIn = (cookie = "") => cookie.split(".", MAX_PROOFS).filter((proof) => /^[\w-]{60,120}$/.test(proof));

/**
 * A key per login. Two-factor login is part of it: whoever knew only the password could otherwise collect any
 * number of proofs before it was turned on, each of them with codes of its own to guess. When it is turned off, those
 * from before count again, but only towards the limits: `login` still tells the owner of the sign-in.
 */
const keysOf = ({ id, passwordHash, totpEnabledAt }: Login) =>
  keysFor("known-device").map((key) =>
    createHmac("sha256", key).update(JSON.stringify([id, passwordHash, totpEnabledAt?.getTime() ?? null])).digest(),
  );

/** The random ID under which attempts of this browser on this login count, or null if it has never signed in to it. */
export function knownDevice(cookie: string | undefined, login: Login = NOBODY): string | null {
  const keys = keysOf(login);
  for (const proof of proofsIn(cookie)) {
    const id = readProof(proof, keys);
    if (id) return id;
  }
  return null;
}

function readProof(proof: string, keys: Buffer[]): string | null {
  for (const key of keys) {
    const [id, expires] = open(proof, key)?.split(":") ?? [];
    // The browser forgets it by itself. A copy would not.
    if (id && Number(expires) * 1000 > Date.now()) return id;
  }
  return null;
}

/**
 * The cookie after a complete sign-in, and after a change to the login by somebody who has just confirmed who they are,
 * as that voids all from before. The ID is new each time, or whoever has an old copy could go on using up
 * the attempts of this browser. The proofs of others who use it stay.
 */
export function rememberDevice(cookie: string | undefined, login: Login): string {
  const keys = keysOf(login);
  const others = proofsIn(cookie).filter((proof) => !keys.some((key) => open(proof, key)));
  const expires = Math.floor(Date.now() / 1000) + KNOWN_DEVICE_SEC;
  const proof = seal(`${randomBytes(16).toString("base64url")}:${expires}`, keys[0]!);
  return [proof, ...others].slice(0, MAX_PROOFS).join(".");
}
