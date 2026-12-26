import { env } from "@/env";

const READING = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Whether a page of another origin made the browser send this change. SameSite=Lax alone would let
 * other subdomains through. A request with neither header does not come from a browser, so it has
 * no cookies of a victim.
 */
export function isForeignChange(method: string, headers: Headers): boolean {
  if (READING.has(method)) return false;
  const origin = headers.get("origin");
  if (origin !== null) return origin !== env.APP_URL;
  const site = headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin";
}

/** Anybody can cause this again and again, so only a few addresses get a line, and each of them once in an hour. */
const MAX_LINES = 5;
const MAX_LENGTH = 100;
const HOUR_MS = 60 * 60 * 1000;
/** Not for longer, or strangers could use up the lines and keep the owner's own address out of the log. */
let logged = { since: 0, origins: new Set<string>() };

/**
 * Whoever opens the app at another address than APP_URL sees every page, but no form works. That is a likely
 * mistake of the first hour, so the log says which address is right. The one that was sent is not to be trusted:
 * only its host is written, and not too much of it.
 */
export function logForeignChange(headers: Headers): void {
  const origin = originOf(headers.get("origin"));
  if (Date.now() - logged.since >= HOUR_MS) logged = { since: Date.now(), origins: new Set() };
  if (logged.origins.has(origin) || logged.origins.size >= MAX_LINES) return;
  logged.origins.add(origin);
  console.warn(`Refused a form that was sent from ${origin}. Forms only work at APP_URL, which is ${env.APP_URL}.`);
}

function originOf(sent: string | null): string {
  const origin = sent !== null && URL.canParse(sent) ? new URL(sent).origin : "null";
  return origin === "null" ? "an unknown page" : origin.slice(0, MAX_LENGTH);
}
