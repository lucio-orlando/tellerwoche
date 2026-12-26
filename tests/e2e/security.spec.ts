import { expect, type Locator, type Page, test } from "@playwright/test";
import { messages } from "@/messages";
import { admin, NEW_PASSWORD } from "./app";
import { totpCode } from "./authenticator";
import { db } from "./db";
import { createHousehold, expireConfirmations, signIn } from "./household";

const t = messages.en;
test.beforeEach(createHousehold);

async function arrive(page: Page) {
  await signIn({ page, t });
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
}

const confirmation = (page: Page) => page.getByRole("dialog", { name: t.confirmation.title });

/** Whether something lies over the middle of a button. The page behind a dialog takes no clicks, but it could hide it. */
const covered = (page: Page) =>
  page.getByRole("dialog").getByRole("button").evaluateAll((buttons) => {
    document.body.style.pointerEvents = "auto";
    return buttons
      .filter((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return !button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      })
      .map((button) => button.textContent);
  });

async function askForNewPassword(page: Page) {
  await page.goto("/einstellungen/passwort");
  await page.getByLabel(t.fields.newPassword, { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: t.password.submit }).click();
  await expect(confirmation(page)).toBeVisible();
}

test("a protected form waits for the password and then goes on with what was typed", async ({ page }) => {
  await arrive(page);
  await expireConfirmations();
  await askForNewPassword(page);
  await expect(page.locator("form").first().locator("[name=password]")).toHaveValue(NEW_PASSWORD);
  await expect.poll(() => covered(page)).toEqual([]);
  const password = confirmation(page).getByLabel(t.fields.password, { exact: true });
  await password.fill("wrong");
  await page.keyboard.press("Enter");
  await expect(password).toHaveAccessibleDescription(t.errors.wrongPassword);
  await expect(password).toBeFocused();
  await password.fill(admin.password);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: t.success.passwordChanged })).toBeFocused();
  await expect(confirmation(page)).toHaveCount(0);

  await page.context().clearCookies();
  await signIn({ page, t }, { ...admin, password: NEW_PASSWORD });
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
});

test("closing the confirmation changes nothing and says so", async ({ page }) => {
  await arrive(page);
  await expireConfirmations();
  const before = await db`select password_hash from "user"`;
  await askForNewPassword(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alert").filter({ hasText: t.errors.confirmPassword })).toBeFocused();
  expect(await db`select password_hash from "user"`).toEqual(before);
});

test("the confirmation leads to the login if the session has ended meanwhile", async ({ page }) => {
  await arrive(page);
  await expireConfirmations();
  await askForNewPassword(page);
  await db`delete from session`;
  await confirmation(page).getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/login/);
});

test("two-factor login from setup to turning it off", async ({ page }) => {
  await arrive(page);
  await page.goto("/einstellungen/zwei-faktor");
  await page.getByRole("button", { name: t.twoFactor.start }).click();
  const uri = await page.getByRole("link", { name: t.twoFactor.openApp }).getAttribute("href");
  const secret = await page.getByRole("definition").innerText();
  expect(new URL(uri!).searchParams.get("secret")).toBe(secret.replaceAll(" ", ""));

  // A phone cannot scan its own screen. On a computer, the image is what is needed.
  const topOf = async (part: Locator) => (await part.boundingBox())!.y;
  const [image, link] = [page.getByRole("img", { name: t.twoFactor.qrCode }), page.getByRole("link", { name: t.twoFactor.openApp })];
  expect(await topOf(link)).toBeLessThan(await topOf(image));
  await page.setViewportSize({ width: 1280, height: 800 });
  expect(await topOf(image)).toBeLessThan(await topOf(link));
  await page.setViewportSize({ width: 390, height: 844 });

  const code = page.getByRole("textbox", { name: t.fields.code });
  await code.fill("000000");
  await page.keyboard.press("Enter");
  await expect(code).toHaveAccessibleDescription(new RegExp(t.errors.invalidCode));
  // The codes must stay on the page even if the access token is renewed at this very moment.
  const cookies = await page.context().cookies();
  await page.context().clearCookies({ name: cookies.find(({ name }) => name.includes("access_token"))!.name });
  await code.fill(totpCode(secret));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: t.twoFactor.codes })).toBeVisible();
  const codes = await page.getByRole("main").getByRole("listitem").allInnerTexts();
  expect(new Set(codes).size).toBe(10);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: t.actions.download }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("tellerwoche-codes.txt");
  await page.getByRole("link", { name: t.navigation.week }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.actions.cancel }).click();
  await expect(page.getByText(codes[0]!)).toBeVisible();
  const question = page.waitForEvent("dialog");
  await page.evaluate(() => void setTimeout(() => location.reload()));
  const dialogOfBrowser = await question;
  expect(dialogOfBrowser.type()).toBe("beforeunload");
  await dialogOfBrowser.dismiss();
  await expect(page.getByText(codes[0]!)).toBeVisible();
  await page.getByRole("button", { name: t.twoFactor.codesDone }).click();
  await expect(page.getByText("You have 10 unused codes left.")).toBeVisible();

  await page.getByRole("button", { name: t.twoFactor.renew }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.twoFactor.renew }).click();
  await expect(page.getByRole("button", { name: t.twoFactor.codesDone })).toBeVisible();
  const [newCode] = await page.getByRole("main").getByRole("listitem").allInnerTexts();
  await page.getByRole("link", { name: t.navigation.week }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.twoFactor.leave }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/einstellungen/zwei-faktor");
  await expireConfirmations();
  await page.getByRole("button", { name: t.twoFactor.turnOff }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.twoFactor.turnOff }).click();
  const dialog = confirmation(page);
  await dialog.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await dialog.getByLabel(t.fields.code).fill(newCode!);
  await dialog.getByRole("button", { name: t.confirmation.submit }).click();
  await expect(page.getByRole("status").filter({ hasText: t.success.twoFactorOff })).toBeFocused();
  await expect(page).toHaveURL("/einstellungen");
  await expect(page.getByRole("link", { name: `${t.twoFactor.title} ${t.twoFactor.off}` })).toBeVisible();
});

test("devices can be signed out", async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage();
  await arrive(other);
  await arrive(page);
  await page.goto("/einstellungen/geraete");
  await page.getByRole("button", { name: /^Sign out / }).click();
  await expect(page.getByRole("status").filter({ hasText: t.success.deviceEnded })).toBeFocused();
  await expect(page.getByText(t.devices.current)).toBeVisible();
  await other.reload();
  await expect(other).toHaveURL(/\/login/);
  await other.context().close();
});

test("the language can be changed and handed back to the browser", async ({ page }) => {
  await arrive(page);
  await page.goto("/einstellungen/profil");
  await page.getByRole("radio", { name: "Español" }).check();
  await page.getByRole("button", { name: t.actions.save }).nth(1).click();
  const es = messages.es;
  await expect(page.getByRole("status").filter({ hasText: es.success.saved })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByRole("radio", { name: "Español" })).toBeChecked();
  await page.getByRole("radio", { name: es.profile.followBrowser }).check();
  await page.getByRole("button", { name: es.actions.save }).nth(1).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("radio", { name: t.profile.followBrowser })).toBeChecked();
});

test("a slow page says that it is loading", async ({ page }) => {
  await arrive(page);
  await db.begin(async (tx) => {
    await tx`lock table security_event`;
    await page.goto("/einstellungen/aktivitaet", { waitUntil: "commit" });
    await expect(page.getByRole("status").filter({ hasText: t.loading })).toBeVisible();
  });
  await expect(page.getByRole("heading", { name: t.activity.title })).toBeVisible();
});

test("older activity is on the next page", async ({ page }) => {
  await arrive(page);
  await db`
    insert into security_event (type, household_id, person_id, created_at)
    select 'invitation_created', household_id, person.id, now() - n * interval '1 minute'
    from person, generate_series(1, 40) as n where name = 'Anna'`;
  await page.goto("/einstellungen/aktivitaet?seite=nichts");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(30);
  await page.getByRole("link", { name: t.activity.older }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(11);
  await expect(page.getByRole("link", { name: t.activity.older })).toHaveCount(0);
  await page.getByRole("link", { name: t.activity.newer }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(30);
});
