import { createHmac } from "node:crypto";
import { env } from "@/env";
import type { Locale } from "@/i18n/locale";
import type { Theme } from "@/theme";
import { keysFor } from "./keys";
import { KNOWN_DEVICE_SEC } from "./known-devices";
import { ACCESS_TOKEN_SEC, CHALLENGE_SEC, type Tokens } from "./session";

// Over https, the __Host- prefix keeps other subdomains from planting these cookies. Browsers only
// accept it with Secure, which in turn would not work on http://localhost.
const secure = () => env.APP_URL.startsWith("https:");

const DAY_SEC = 24 * 60 * 60;
const YEAR_SEC = 365 * DAY_SEC;

type CookieName = "access_token" | "refresh_token" | "login_challenge" | "locale" | "theme" | "two_factor_later" | "known_device";

export const cookieName = (name: CookieName) => `${secure() ? "__Host-" : ""}${name}`;

function cookie(name: CookieName, value: string, maxAge: number) {
  return {
    name: cookieName(name),
    value,
    httpOnly: true,
    secure: secure(),
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export function sessionCookies({ access, refresh, device }: Tokens) {
  const cookies = [cookie("access_token", access, ACCESS_TOKEN_SEC)];
  if (refresh) {
    const maxAge = Math.floor((refresh.expiresAt.getTime() - Date.now()) / 1000);
    cookies.push(cookie("refresh_token", refresh.token, maxAge));
  }
  // It stays after signing out, which is what it is for.
  if (device) cookies.push(deviceCookie(device));
  return cookies;
}

export const deviceCookie = (device: string) => cookie("known_device", device, KNOWN_DEVICE_SEC);

export const challengeCookie = (challenge: string) => cookie("login_challenge", challenge, CHALLENGE_SEC);

/**
 * Puts away the advice to turn on two-factor login, for this login in this browser and for three months. It stays
 * after signing out, so it does not say whose it is.
 */
export const laterCookie = (userId: string) => cookie("two_factor_later", laterMarks(userId)[0]!, 90 * DAY_SEC);

export const isPutAway = (value: string | undefined, userId: string) => value !== undefined && laterMarks(userId).includes(value);

const laterMarks = (userId: string) =>
  keysFor("two-factor-later").map((key) => createHmac("sha256", key).update(userId).digest("base64url"));

export const localeCookie = (locale: Locale) => cookie("locale", locale, YEAR_SEC);

/** Belongs to the device, so it stays after signing out. Without it, the app follows the device. */
export const themeCookie = (theme: Exclude<Theme, "auto">) => cookie("theme", theme, YEAR_SEC);

/**
 * Replaces a cookie with an expired one. Next.js sends cookies of the proxy a second time without
 * `Max-Age=0`, which would keep an empty cookie. It does repeat the date.
 */
export const expiredCookie = (name: CookieName) => ({ ...cookie(name, "", 0), expires: new Date(0) });
