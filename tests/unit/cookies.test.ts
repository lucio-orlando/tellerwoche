import { afterEach, expect, test, vi } from "vitest";

async function loadFor(appUrl: string, secrets: { AUTH_SECRET: string; AUTH_SECRET_PREVIOUS?: string } = { AUTH_SECRET: "a".repeat(32) }) {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "postgres://user:password@localhost:5432/meal");
  vi.stubEnv("APP_URL", appUrl);
  for (const [name, value] of Object.entries(secrets)) vi.stubEnv(name, value);
  vi.stubEnv("SETUP_TOKEN", "s".repeat(32));
  return import("@/server/cookies");
}

async function cookiesFor(appUrl: string, device?: string) {
  const { sessionCookies } = await loadFor(appUrl);
  return sessionCookies({ access: "a", refresh: { token: "r", expiresAt: new Date(Date.now() + 60_500) }, device });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test("over https, cookies are bound to this host", async () => {
  const shared = { httpOnly: true, secure: true, sameSite: "lax", path: "/" };
  expect(await cookiesFor("https://essen.example.ch", "d")).toEqual([
    { name: "__Host-access_token", value: "a", maxAge: 900, ...shared },
    { name: "__Host-refresh_token", value: "r", maxAge: 60, ...shared },
    { name: "__Host-known_device", value: "d", maxAge: 365 * 24 * 60 * 60, ...shared },
  ]);
});

test.each(["HTTPS://essen.example.ch", "Https://Essen.Example.ch/", "https://essen.example.ch:443"])(
  "however https is written: %s",
  async (url) => {
    const cookies = await cookiesFor(url);
    expect(cookies.map(({ name, secure }) => [name, secure])).toEqual([
      ["__Host-access_token", true],
      ["__Host-refresh_token", true],
    ]);
  },
);

test.each(["HTTP://192.168.1.20:3000", "Http://essen.example.ch"])("there are no cookies for %s", async (url) => {
  await expect(cookiesFor(url)).rejects.toThrow(/APP_URL/);
});

test("on http://localhost they work without Secure", async () => {
  const cookies = await cookiesFor("http://localhost:3000");
  expect(cookies.map(({ name, secure, httpOnly }) => [name, secure, httpOnly])).toEqual([
    ["access_token", false, true],
    ["refresh_token", false, true],
  ]);
});

test("what is put away for a login says nothing about it, and counts for nobody else", async () => {
  const [anna, beat] = ["5f0c9f0e-0d3c-4d7b-9a53-0d6f3c1b2a10", "0a4e5b60-93a7-4a53-8b8e-6f1f5f9d7c21"];
  const [old, next] = ["a".repeat(32), "b".repeat(32)];
  const { laterCookie, isPutAway } = await loadFor("http://localhost:3000", { AUTH_SECRET: old });
  const { value } = laterCookie(anna);
  expect(value).toMatch(/^[\w-]{43}$/);
  expect(value).not.toContain(anna.slice(0, 8));
  expect([anna, beat].map((id) => isPutAway(value, id))).toEqual([true, false]);
  expect([undefined, "", anna].map((other) => isPutAway(other, anna))).toEqual([false, false, false]);
  // Still after the secret was replaced, as long as the previous one counts.
  expect((await loadFor("http://localhost:3000", { AUTH_SECRET: next, AUTH_SECRET_PREVIOUS: old })).isPutAway(value, anna)).toBe(true);
});

test("the look of the app is kept for a year on the device, out of reach of scripts", async () => {
  const { themeCookie } = await loadFor("https://essen.example.ch");
  expect(themeCookie("dark")).toEqual({
    name: "__Host-theme",
    value: "dark",
    maxAge: 365 * 24 * 60 * 60,
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
  });
});

test("removed cookies also carry a past date, because Next.js can lose Max-Age=0", async () => {
  const { expiredCookie } = await loadFor("https://essen.example.ch");
  expect(expiredCookie("refresh_token")).toMatchObject({
    name: "__Host-refresh_token",
    value: "",
    maxAge: 0,
    expires: new Date(0),
  });
});
