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
  if (origin !== null) return origin !== new URL(env.APP_URL).origin;
  const site = headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin";
}
