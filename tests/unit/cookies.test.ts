import { afterEach, expect, test, vi } from "vitest";

async function loadFor(appUrl: string) {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "postgres://user:password@localhost:5432/meal");
  vi.stubEnv("APP_URL", appUrl);
  vi.stubEnv("AUTH_SECRET", "a".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "s".repeat(32));
  return import("@/server/cookies");
}

async function cookiesFor(appUrl: string) {
  const { sessionCookies } = await loadFor(appUrl);
  return sessionCookies({ access: "a", refresh: { token: "r", expiresAt: new Date(Date.now() + 60_500) } });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test("over https, cookies are bound to this host", async () => {
  const shared = { httpOnly: true, secure: true, sameSite: "lax", path: "/" };
  expect(await cookiesFor("https://essen.example.ch")).toEqual([
    { name: "__Host-access_token", value: "a", maxAge: 900, ...shared },
    { name: "__Host-refresh_token", value: "r", maxAge: 60, ...shared },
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

test("removed cookies also carry a past date, because Next.js can lose Max-Age=0", async () => {
  const { expiredCookie } = await loadFor("https://essen.example.ch");
  expect(expiredCookie("refresh_token")).toMatchObject({
    name: "__Host-refresh_token",
    value: "",
    maxAge: 0,
    expires: new Date(0),
  });
});
