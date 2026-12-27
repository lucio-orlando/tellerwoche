import { readdirSync } from "node:fs";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { type Messages, messages } from "@/messages";
import { admin, besideApp } from "./app";
import { totpCode } from "./authenticator";
import { db } from "./db";
import { everywhere } from "./everywhere";
import { createHousehold, expireConfirmations, signIn, signOut } from "./household";
import { startHttps } from "./https";
import { startServer } from "./server";
import { isInside, lookThrough, VIEWS } from "./views";

test.describe.configure({ mode: "serial", timeout: 240_000 });

/** As others reach it. Only then does the app ask for the second step. */
const ON_SERVER = besideApp(2, "https");
const BEHIND = besideApp(3);
const SETUP = "/zweiter-schritt";
const t = messages.en;
const stops: (() => Promise<unknown>)[] = [];

test.beforeAll(async () => {
  stops.push(await startServer(BEHIND, { APP_URL: ON_SERVER }), await startHttps(ON_SERVER, BEHIND));
});
test.beforeEach(createHousehold);
test.afterAll(async () => {
  for (const stop of stops.reverse()) await stop();
});

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const open = async (browser: Browser) =>
  (await browser.newContext({ baseURL: ON_SERVER, ignoreHTTPSErrors: true, locale: "en-GB", ...PHONE })).newPage();
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

/** From the button to the recovery codes. Returns the key of the authenticator app and the codes. */
async function connect(page: Page, texts: Messages, [start, confirm]: [string, string], look?: (name: string) => Promise<void>) {
  await page.getByRole("button", { name: start }).click();
  await expect(page.getByRole("img", { name: texts.twoFactor.qrCode })).toBeVisible();
  await look?.("second-step-scan");
  const secret = await page.getByRole("definition").innerText();
  await page.getByRole("textbox", { name: texts.fields.code }).fill(totpCode(secret));
  await page.getByRole("button", { name: confirm }).click();
  await expect(page.getByRole("heading", { name: texts.twoFactor.codes })).toBeVisible();
  await look?.("second-step-codes");
  return { secret, codes: await page.getByRole("main").getByRole("listitem").allInnerTexts() };
}

/** Somebody who has fetched the key, and then took too long. Leaves the message about it on the screen. */
async function takeTooLong(page: Page, texts: Messages) {
  await page.getByRole("button", { name: texts.twoFactor.start }).click();
  const code = page.getByRole("textbox", { name: texts.fields.code });
  await expect(code).toBeVisible();
  const secret = await page.getByRole("definition").innerText();
  await db`update "user" set totp_started_at = now() - interval '16 minutes'`;
  await code.fill(totpCode(secret));
  await page.getByRole("button", { name: texts.twoFactor.confirm }).click();
  await expect(page.getByRole("alert").filter({ hasText: texts.errors.twoFactorState })).toBeVisible();
}

const enter = async (page: Page, code: string) => {
  await page.getByRole("textbox", { name: t.fields.code }).fill(code);
  await page.getByRole("button", { name: t.login.codeSubmit }).click();
};
/** Every code works once, and tests are faster than the clock. */
const forgetLastCode = () => db`update "user" set totp_last_step = null`;

test("nobody gets into the app with the password alone", async ({ browser }) => {
  const page = await open(browser);
  await signIn({ page, t });
  await expect(page).toHaveURL(SETUP);
  await expect(title(page, t.secondStep.title)).toBeVisible();
  // Every page that is always there, by its folder.
  const paths = readdirSync("src/app", { recursive: true, encoding: "utf8" })
    .filter((file) => /^\((app|cooking)\).*page\.tsx$/.test(file) && !file.includes("["))
    .map((file) => file.replace(/^\(\w+\)|\/page\.tsx$/g, ""));
  expect(paths.length).toBeGreaterThan(15);
  for (const path of paths) {
    await page.goto(`${path}/`);
    await expect(page, path).toHaveURL(SETUP);
  }
  await page.getByRole("button", { name: t.actions.signOut }).click();
  await expect(page).toHaveURL("/login");
  await page.goto(SETUP);
  await expect(page).toHaveURL("/login");
  await page.context().close();
});

test("the phone is connected once, and asked for from then on", async ({ browser }) => {
  const page = await open(browser);
  await signIn({ page, t });
  await expect(page).toHaveURL(SETUP);
  // As if the page had been left open for an hour.
  await expireConfirmations();
  await page.getByRole("button", { name: t.twoFactor.start }).click();
  await page.getByRole("dialog").getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("img", { name: t.twoFactor.qrCode })).toBeVisible();
  const code = page.getByRole("textbox", { name: t.fields.code });
  await code.fill("000000");
  await page.keyboard.press("Enter");
  await expect(code).toHaveAccessibleDescription(new RegExp(t.errors.invalidCode));
  const secret = await page.getByRole("definition").innerText();
  // The codes have to stay although the way into the app is open now, and although the session is renewed.
  await page.context().clearCookies({ name: "__Host-access_token" });
  await code.fill(totpCode(secret));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: t.twoFactor.codes })).toBeVisible();
  await expect(page.getByRole("button", { name: t.actions.signOut })).toHaveCount(0);
  const [recovery] = await page.getByRole("main").getByRole("listitem").allInnerTexts();
  await page.getByRole("button", { name: t.twoFactor.codesDone }).click();
  await expect(title(page, t.week.current)).toBeVisible();
  // Whoever comes back to the page finds a way on.
  await page.goto(SETUP);
  await page.getByRole("link", { name: t.secondStep.goOn }).click();
  await expect(title(page, t.week.current)).toBeVisible();

  await signOut({ page, t });
  await signIn({ page, t });
  await enter(page, recovery!);
  await expect(title(page, t.week.current)).toBeVisible();
  await page.context().close();
});

test("whoever takes too long, or has done it in another tab, gets on with one press", async ({ browser }) => {
  const page = await open(browser);
  await signIn({ page, t });
  await expect(title(page, t.secondStep.title)).toBeVisible();
  const stale = await page.context().newPage();
  await stale.goto(SETUP);
  await expect(title(stale, t.secondStep.title)).toBeVisible();

  await takeTooLong(page, t);
  // An app on the Home Screen has no button of its own for that.
  await page.getByRole("button", { name: t.twoFactor.reload }).click();
  const { codes } = await connect(page, t, [t.twoFactor.start, t.twoFactor.confirm]);

  await stale.getByRole("button", { name: t.twoFactor.start }).click();
  await expect(stale.getByRole("alert").filter({ hasText: t.errors.twoFactorState })).toBeVisible();
  await stale.getByRole("button", { name: t.twoFactor.reload }).click();
  // The codes may be gone with that tab. New ones are one press away.
  await stale.getByRole("link", { name: t.secondStep.newCodes }).click();
  await expect(stale.getByRole("button", { name: t.twoFactor.renew })).toBeVisible();
  await stale.close();

  await page.getByRole("button", { name: t.twoFactor.codesDone }).click();
  await expect(title(page, t.week.current)).toBeVisible();
  await signOut({ page, t });
  await signIn({ page, t });
  await enter(page, codes[0]!);
  await expect(title(page, t.week.current)).toBeVisible();
  await page.context().close();
});

test("a new phone takes over, and nothing offers to turn the second step off", async ({ browser }) => {
  const page = await open(browser);
  await signIn({ page, t });
  const old = await connect(page, t, [t.twoFactor.start, t.twoFactor.confirm]);
  await page.getByRole("button", { name: t.twoFactor.codesDone }).click();
  await expect(title(page, t.week.current)).toBeVisible();
  await page.goto("/einstellungen/zwei-faktor");
  await expect(page.getByRole("button", { name: t.twoFactor.renew })).toBeVisible();
  await expect(page.getByRole("button", { name: t.twoFactor.turnOff })).toHaveCount(0);
  const next = await connect(page, t, [t.twoFactor.newPhoneStart, t.twoFactor.newPhoneConfirm]);
  expect(next.secret).not.toBe(old.secret);
  await page.getByRole("button", { name: t.twoFactor.codesDone }).click();
  await expect(page.getByRole("button", { name: t.twoFactor.newPhoneStart })).toBeVisible();

  await signOut({ page, t });
  await signIn({ page, t });
  await forgetLastCode();
  for (const wrong of [totpCode(old.secret), old.codes[0]!]) {
    await enter(page, wrong);
    await expect(page.getByText(t.errors.invalidCode)).toBeVisible();
    await expect(page.getByLabel(t.fields.code)).toHaveValue("");
  }
  await enter(page, totpCode(next.secret));
  await expect(title(page, t.week.current)).toBeVisible();
  await page.context().close();
});

test("it looks right everywhere", async ({ browser }) => {
  await everywhere(
    browser,
    async ({ page, t, check }) => {
      await db`update "user" set totp_secret = null, totp_enabled_at = null, totp_removed_at = null`;
      await signIn({ page, t });
      await expect(title(page, t.secondStep.title)).toBeVisible();
      await check("second-step");
      await takeTooLong(page, t);
      await check("second-step-again");
      await page.getByRole("button", { name: t.twoFactor.reload }).click();
      await connect(page, t, [t.twoFactor.start, t.twoFactor.confirm], check);
      await page.getByRole("button", { name: t.twoFactor.codesDone }).click();
      await expect(title(page, t.week.current)).toBeVisible();
      await page.goto("/einstellungen/zwei-faktor");
      await expect(page.getByRole("button", { name: t.twoFactor.newPhoneStart })).toBeVisible();
      await check("two-factor-on-server");
      await page.goto(SETUP);
      await expect(page.getByRole("link", { name: t.secondStep.goOn })).toBeVisible();
      await check("second-step-done");
      await db`update "user" set totp_secret = null, totp_enabled_at = null, totp_removed_at = now()`;
      await page.goto("/");
      await expect(title(page, t.twoFactor.removed)).toBeVisible();
      await check("second-step-removed");
    },
    ON_SERVER,
  );
});

test("it fits on small screens and with large letters", async ({ browser }) => {
  for (const view of VIEWS) {
    await db`truncate rate_limit`;
    const page = await open(browser);
    await lookThrough(page, view);
    await signIn({ page, t });
    await expect(title(page, t.secondStep.title)).toBeVisible();
    await isInside(page, "main");
    await page.getByRole("button", { name: t.twoFactor.start }).click();
    await expect(page.getByRole("img", { name: t.twoFactor.qrCode })).toBeVisible();
    await isInside(page, "main");
    await page.goto(SETUP);
    await takeTooLong(page, t);
    await isInside(page, "main");
    await db`update "user" set totp_enabled_at = now()`;
    await page.getByRole("button", { name: t.twoFactor.reload }).click();
    await expect(page.getByRole("link", { name: t.secondStep.newCodes })).toBeVisible();
    await isInside(page, "main");
    await db`update "user" set totp_secret = null, totp_enabled_at = null`;
    await page.context().close();
  }
});
