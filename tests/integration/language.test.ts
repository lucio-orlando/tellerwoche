import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { setLocaleAction } from "@/i18n/actions";
import { messages } from "@/messages";
import { getI18n } from "@/server/i18n";
import { saveLocale } from "@/server/profile";
import { emptyDatabase, formOf, setupAdmin, startDatabase } from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(emptyDatabase);

const localeFor = async (browser: Browser) => (await browser.run(getI18n)).locale;
const choose = (browser: Browser, locale: string) => browser.run(() => setLocaleAction(formOf({ locale })));

test("visitors see their browser's language until they choose one", async () => {
  const browser = new Browser();
  expect(await browser.run(getI18n)).toEqual({ locale: "de-CH", t: messages["de-CH"] });
  browser.acceptLanguage = "es-ES,es;q=0.9";
  expect(await browser.run(getI18n)).toEqual({ locale: "es", t: messages.es });
  await choose(browser, "en");
  expect(await localeFor(browser)).toBe("en");
});

test("a signed-in person's choice belongs to their login, on every device", async () => {
  const browser = new Browser();
  const { userId } = await setupAdmin(browser);
  browser.acceptLanguage = "en";
  expect(await localeFor(browser)).toBe("en");
  expect(await browser.member()).toMatchObject({ locale: null, language: "en" });

  await choose(browser, "es");
  expect(await db.select({ locale: user.locale }).from(user).where(eq(user.id, userId))).toEqual([{ locale: "es" }]);
  browser.jar.delete("locale");
  expect(await localeFor(browser)).toBe("es");
  expect(await browser.member()).toMatchObject({ locale: "es", language: "es" });
  // Signed out, the browser counts again.
  browser.loseAccessToken();
  expect(await localeFor(browser)).toBe("en");
});

test("a choice on a public page sticks although the access token has expired", async () => {
  const browser = new Browser();
  const { userId } = await setupAdmin(browser);
  await choose(browser, "en");
  browser.loseAccessToken();
  await choose(browser, "es");
  expect(await db.select({ locale: user.locale }).from(user).where(eq(user.id, userId))).toEqual([{ locale: "es" }]);
  // The session was renewed as usual, so it goes on.
  expect((await browser.member()).userId).toBe(userId);
  browser.loseAccessToken();
  await browser.request();
  expect((await browser.member()).locale).toBe("es");
});

test("a refresh token that is not valid changes only the cookie", async () => {
  const browser = new Browser();
  const { userId } = await setupAdmin(browser);
  await db.execute(sql`delete from session`);
  browser.loseAccessToken();
  await choose(browser, "es");
  expect(browser.jar.get("locale")).toBe("es");
  expect(browser.jar.has("access_token")).toBe(false);
  expect(await db.select({ locale: user.locale }).from(user).where(eq(user.id, userId))).toEqual([{ locale: null }]);
});

test.each(["with", "without"])("a broken database keeps the choice in the cookie, %s an access token", async (access) => {
  const browser = new Browser();
  await setupAdmin(browser);
  if (access === "without") browser.loseAccessToken();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await db.execute(sql`alter table session rename to session_gone`);
  try {
    await choose(browser, "es");
  } finally {
    await db.execute(sql`alter table session_gone rename to session`);
  }
  expect(browser.jar.get("locale")).toBe("es");
  expect(browser.jar.has("refresh_token")).toBe(true);
  expect(log.mock.calls).toEqual([[expect.any(String), expect.stringContaining('relation "session" does not exist')]]);
  log.mockRestore();
});

test("following the browser forgets the stored language", async () => {
  const browser = new Browser();
  const ctx = await setupAdmin(browser);
  await saveLocale(ctx, "es");
  await saveLocale(ctx, null);
  browser.acceptLanguage = "en";
  expect(await localeFor(browser)).toBe("en");
});

test("an unknown language changes nothing", async () => {
  const browser = new Browser();
  const { userId } = await setupAdmin(browser);
  for (const locale of ["fr", "", "de-ch", "__proto__"]) await choose(browser, locale);
  await browser.run(() => setLocaleAction(new FormData()));
  expect(browser.jar.has("locale")).toBe(false);

  browser.jar.set("locale", "fr");
  await db.execute(sql`update "user" set locale = 'xx' where id = ${userId}`);
  browser.acceptLanguage = "en";
  expect(await localeFor(browser)).toBe("en");
});

test("without the database, errors still appear in the visitor's language", async () => {
  const browser = new Browser();
  await setupAdmin(browser);
  await choose(browser, "es");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await db.execute(sql`alter table session rename to session_gone`);
  try {
    expect(await localeFor(browser)).toBe("es");
    browser.loseAccessToken();
    const { response } = await browser.request();
    expect(response.status).toBe(503);
    expect(await response.text()).toBe(messages.es.errors.unavailable);
  } finally {
    await db.execute(sql`alter table session_gone rename to session`);
    log.mockRestore();
  }
});
