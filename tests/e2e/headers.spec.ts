import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { messages } from "@/messages";
import { picture } from "../pictures";
import { admin, APP_URL } from "./app";
import { db } from "./db";
import { createHousehold, signIn } from "./household";
import { BUILT_APP, startServer } from "./server";

test.beforeAll(createHousehold);

const SECRET = "x".repeat(43);
const styles = readdirSync(join(BUILT_APP, ".next/static/chunks")).find((name) => name.endsWith(".css"));

/** Says exactly what the app sends. Browsers and fetch hide some of it. */
function ask(path: string, { method = "GET", headers = {}, app = APP_URL }: { method?: string; headers?: Record<string, string>; app?: string } = {}) {
  return new Promise<{ status: number; headers: Record<string, string>; cookies: string[]; body: string }>((resolve, reject) => {
    const { hostname, port } = new URL(app);
    request({ hostname, port, path, method, headers }, (answer) => {
      let body = "";
      answer.setEncoding("utf8").on("data", (part: string) => (body += part));
      answer.on("end", () => {
        const { "set-cookie": cookies = [], ...others } = answer.headers;
        resolve({ status: answer.statusCode!, headers: others as Record<string, string>, cookies, body });
      });
    }).on("error", reject).end();
  });
}

const PAGE = /^default-src 'none'; script-src 'nonce-[\w+/]{22}==' 'strict-dynamic' 'wasm-unsafe-eval'; style-src 'self' 'nonce-[\w+/]{22}=='; /;
/** For everything that is no page: nothing in it may run or load. */
const NOTHING = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const EVERYWHERE = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "x-frame-options": "DENY",
  "x-robots-tag": "noindex",
  "permissions-policy": expect.stringMatching(/^camera=\(self\), microphone=\(\), /),
};

const ANSWERS: { what: string; path: string; status: number; policy: RegExp | string; ask?: Parameters<typeof ask>[1]; more?: object }[] = [
  { what: "the login", path: "/login", status: 200, policy: PAGE },
  { what: "a page that leads to the login", path: "/", status: 307, policy: PAGE },
  { what: "an invitation", path: `/einladung/${SECRET}`, status: 200, policy: PAGE, more: { "referrer-policy": "no-referrer" } },
  { what: "a link for a new password", path: `/passwort/${SECRET}`, status: 200, policy: PAGE, more: { "referrer-policy": "no-referrer" } },
  { what: "a page that does not exist", path: "/gibt-es-nicht", status: 404, policy: PAGE },
  { what: "an address that is none", path: "/%E0%A4%A", status: 404, policy: PAGE },
  { what: "a page beside the files of Next.js", path: "/_next/nichts", status: 404, policy: PAGE },
  { what: "a change from a foreign page", path: "/login", status: 403, policy: NOTHING, ask: { method: "POST", headers: { origin: "https://evil.example" } } },
  { what: "a route without a session", path: "/plan/auswahl", status: 401, policy: PAGE },
  { what: "a route that is asked with a body", path: "/plan/vorschlaege", status: 401, policy: PAGE, ask: { method: "POST", headers: { origin: APP_URL } } },
  { what: "a picture that does not exist", path: `/bilder/${randomUUID()}`, status: 404, policy: NOTHING },
  { what: "a page beside the pictures", path: "/bilder/a/b/c", status: 404, policy: PAGE },
  { what: "the health of the app", path: "/api/health", status: 200, policy: NOTHING },
  { what: "the icon", path: "/icon.svg", status: 200, policy: NOTHING },
  { what: "an icon of the installed app", path: "/icons/icon-192.png", status: 200, policy: NOTHING },
  { what: "an icon that does not exist", path: "/icons/nichts.png", status: 404, policy: NOTHING },
  { what: "a page beside the icons", path: "/icons/nichts", status: 404, policy: PAGE },
  { what: "a static file", path: `/_next/static/chunks/${styles}`, status: 200, policy: NOTHING },
  { what: "a static file that does not exist", path: "/_next/static/nichts.js", status: 404, policy: NOTHING },
];

for (const { what, path, status, policy, ask: how, more } of ANSWERS) {
  test(`${what} (${status}) has all security headers`, async () => {
    const answer = await ask(path, how);
    expect(answer.status).toBe(status);
    expect(answer.headers).toMatchObject({ ...EVERYWHERE, ...more });
    expect(answer.headers["content-security-policy"]).toEqual(typeof policy === "string" ? policy : expect.stringMatching(policy));
    expect(answer.headers).not.toHaveProperty("x-powered-by");
    // The reverse proxy sends it, see the README. Twice would be against the standard.
    expect(answer.headers).not.toHaveProperty("strict-transport-security");
  });
}

test("a picture has the headers of the picture, and still the policy of a file", async ({ page }) => {
  await signIn({ page, t: messages.en });
  await page.waitForURL((url) => url.pathname !== "/login");
  const id = randomUUID();
  await db`insert into image (id, household_id) select ${id}, id from household`;
  await mkdir(join(process.env.DATA_DIR!, "images"), { recursive: true });
  await writeFile(join(process.env.DATA_DIR!, "images", `${id}.webp`), await picture().webp().toBuffer());
  const answer = await page.request.get(`/bilder/${id}`);
  expect(answer.status()).toBe(200);
  expect(answer.headers()).toMatchObject({
    ...EVERYWHERE,
    "content-security-policy": NOTHING,
    "cache-control": "private, max-age=31536000, immutable",
  });
});

test("while the database is away, the answer has all security headers and does not say why", async ({ page }) => {
  await db`truncate rate_limit`;
  await signIn({ page, t: messages.en });
  await page.waitForURL((url) => url.pathname !== "/login");
  const renewal = (await page.context().cookies()).find(({ name }) => name === "refresh_token")!;
  await db`alter table session rename to session_gone`;
  try {
    const answer = await ask("/", { headers: { cookie: `refresh_token=${renewal.value}`, "accept-language": "en" } });
    expect([answer.status, answer.body]).toEqual([503, messages.en.errors.unavailable]);
    expect(answer.headers).toMatchObject(EVERYWHERE);
    expect(answer.headers["content-security-policy"]).toMatch(PAGE);
  } finally {
    await db`alter table session_gone rename to session`;
  }
});

test("each answer has a nonce of its own, on every script in it, whatever the visitor sends", async () => {
  const nonceOf = ({ headers }: { headers: Record<string, string> }) => /'nonce-([^']+)'/.exec(headers["content-security-policy"]!)?.[1];
  const answers = [await ask("/login"), await ask("/login", { headers: { "content-security-policy": "script-src 'nonce-ZXZpbA=='" } })];
  expect(new Set(answers.map(nonceOf)).size).toBe(2);
  for (const answer of answers) {
    const scripts = answer.body.match(/<script\b[^>]*>/g)!;
    expect(scripts.length).toBeGreaterThan(3);
    expect(scripts.filter((tag) => !tag.includes(`nonce="${nonceOf(answer)}"`))).toEqual([]);
    expect(answer.body).not.toMatch(/<[^>]+ style="/);
  }
});

test("the exceptions for development are not even part of the built app", async () => {
  const folder = join(BUILT_APP, ".next/server");
  const names = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".js"));
  const files = await Promise.all(names.map((name) => readFile(join(folder, name), "utf8")));
  const policies = files.filter((code) => code.includes("'strict-dynamic'"));
  expect(policies.length).toBeGreaterThan(0);
  for (const code of policies) expect(code).not.toMatch(/'unsafe-(eval|inline)'/);
});

test("nobody can have pictures converted, as the app does not use that part of Next.js", async () => {
  expect((await ask("/_next/image?url=%2Ficon.svg&w=64&q=75")).status).toBe(404);
});

test("over https, every cookie is bound to this host and hidden from scripts", async () => {
  const local = `http://localhost:${Number(new URL(APP_URL).port) + 1}`;
  const stop = await startServer(local, { APP_URL: "https://essen.example.ch" });
  try {
    const { cookies } = await ask("/", { app: local, headers: { cookie: "__Host-refresh_token=nothing" } });
    // Next.js sends what the proxy sets twice.
    expect(new Set(cookies.map((cookie) => cookie.split("=")[0]))).toEqual(new Set(["__Host-access_token", "__Host-refresh_token"]));
    for (const cookie of cookies) expect(cookie).toMatch(/^__Host-(?=.*; Path=\/(;|$))(?=.*; Secure)(?=.*; HttpOnly)(?=.*; SameSite=lax)(?!.*Domain)/i);
  } finally {
    stop();
  }
});

test("over http://localhost, the cookies of a login are hidden from scripts and other sites", async ({ page }) => {
  await db`truncate rate_limit`;
  await signIn({ page, t: messages.en }, admin);
  await page.waitForURL((url) => url.pathname !== "/login");
  // `signIn` itself adds the other one.
  const cookies = (await page.context().cookies()).filter(({ name }) => name !== "two_factor_later");
  expect(cookies.map(({ name }) => name).sort()).toEqual(["access_token", "known_device", "refresh_token"]);
  for (const cookie of cookies) expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
  expect(await page.evaluate(() => document.cookie)).toBe("");
});
