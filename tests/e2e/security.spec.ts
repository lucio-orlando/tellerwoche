import { expect, type Locator, type Page, test } from "@playwright/test";
import { messages } from "@/messages";
import { admin, member, NEW_PASSWORD } from "./app";
import { totpCode } from "./authenticator";
import { db } from "./db";
import { createHousehold, expireConfirmations, signIn, signOut } from "./household";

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

test("whoever guesses codes neither keeps the owner out nor stays unnoticed", async ({ page, browser }) => {
  await arrive(page);
  await page.goto("/einstellungen/zwei-faktor");
  await page.getByRole("button", { name: t.twoFactor.start }).click();
  const secret = await page.getByRole("definition").innerText();
  await page.getByRole("textbox", { name: t.fields.code }).fill(totpCode(secret));
  await page.getByRole("button", { name: t.twoFactor.confirm }).click();
  await expect(page.getByRole("heading", { name: t.twoFactor.codes })).toBeVisible();
  const codes = await page.getByRole("main").getByRole("listitem").allInnerTexts();
  await page.getByRole("button", { name: t.twoFactor.codesDone }).click();
  const enter = async (screen: Page, value: string) => {
    await screen.getByLabel(t.fields.code).fill(value);
    await screen.getByRole("button", { name: t.login.codeSubmit }).click();
  };
  const comeBack = async (code: string) => {
    await signOut({ page, t });
    await signIn({ page, t });
    await enter(page, code);
    await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  };
  // From now on this browser is known.
  await comeBack(codes[0]!);

  const stranger = await (await browser.newContext()).newPage();
  // Five wrong codes would lead back to the password.
  for (const tries of [4, 4, 2]) {
    await signIn({ page: stranger, t });
    for (let n = 1; n <= tries; n++) {
      await enter(stranger, "000000");
      await expect(stranger.getByText(t.errors.invalidCode)).toBeVisible();
      await expect(stranger.getByLabel(t.fields.code)).toHaveValue("");
    }
  }
  await enter(stranger, "000000");
  await expect(stranger.getByText(t.errors.tooManyAttempts)).toBeVisible();
  // As if this had gone on for hours.
  await db`update rate_limit set attempts = array_fill(now(), array[30]) where key like 'code:%:day'`;
  await enter(stranger, "000000");
  await expect(stranger.getByText(t.errors.tooManyCodes)).toBeVisible();

  await comeBack(codes[1]!);
  const notice = page.getByRole("region", { name: t.passwordNotice.title });
  await notice.getByRole("link", { name: t.password.title }).click();
  await page.getByLabel(t.fields.newPassword, { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: t.password.submit }).click();
  await expect(page.getByRole("status").filter({ hasText: t.success.passwordChanged })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  await expect(notice).toHaveCount(0);

  await signIn({ page: stranger, t }, { ...admin, password: NEW_PASSWORD });
  await enter(stranger, codes[2]!);
  await expect(stranger.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  await stranger.context().close();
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

test("what one person has left open changes nothing for whoever signs in after them", async ({ page, context, browser }) => {
  // So that both have devices that could be signed out.
  const elsewhere = await Promise.all([admin, admin, member].map(async (login) => {
    const other = await (await browser.newContext()).newPage();
    await signIn({ page: other, t }, login);
    await expect(other.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
    return other.context();
  }));
  await arrive(page);
  // Nobody has answered the first question yet, and both have to hear about a reset.
  await db`update person set goals_visible = null where user_id is not null`;
  await db`update "user" set reset_link_at = now()`;
  const open = async (path: string, title: string) => {
    const tab = await context.newPage();
    await tab.goto(path);
    await expect(tab.getByRole("heading", { level: 1, name: title })).toBeVisible();
    return tab;
  };
  const password = await open("/einstellungen/passwort", t.password.title);
  const devices = await open("/einstellungen/geraete", t.devices.title);
  const twoFactor = await open("/einstellungen/zwei-faktor", t.twoFactor.title);
  const profile = await open("/einstellungen/profil", t.profile.title);
  const welcome = await open("/willkommen", "Welcome, Anna");
  const notice = page.getByRole("region", { name: t.resetNotice.title });
  await page.reload();
  await expect(notice).toBeVisible();

  const beside = await context.newPage();
  await signOut({ page: beside, t });
  await signIn({ page: beside, t }, member);
  await expect(beside.getByRole("heading", { level: 1, name: "Welcome, Beat" })).toBeVisible();
  const stored = async () => [
    await db`select email, password_hash, locale, totp_secret, reset_link_at from "user" order by email`,
    await db`select id, user_id from session order by id`,
    await db`select name, goals_visible from person order by name`,
  ];
  const before = await stored();
  const refused = (tab: Page) => expect(tab.getByRole("main").getByRole("alert").filter({ hasText: t.errors.otherPerson })).toBeFocused();

  await password.getByLabel(t.fields.newPassword, { exact: true }).fill(NEW_PASSWORD);
  await password.getByRole("button", { name: t.password.submit }).click();
  await refused(password);
  await devices.getByRole("button", { name: t.devices.endOthers }).click();
  await refused(devices);
  await twoFactor.getByRole("button", { name: t.twoFactor.start }).click();
  await refused(twoFactor);
  await profile.getByRole("radio", { name: "Español" }).check();
  await profile.getByRole("button", { name: t.actions.save }).nth(1).click();
  await refused(profile);
  await welcome.getByRole("radio", { name: t.welcome.yes }).check();
  await welcome.getByRole("button", { name: t.welcome.submit }).click();
  await refused(welcome);
  await notice.getByRole("button", { name: t.actions.dismiss }).click();
  await refused(page);
  expect(await stored()).toEqual(before);

  // Going on in the tab of the other person, everything is that of whoever is signed in now.
  await devices.getByRole("link", { name: t.settings.title }).first().click();
  await devices.getByRole("link", { name: t.password.title }).first().click();
  await devices.getByLabel(t.fields.newPassword, { exact: true }).fill(NEW_PASSWORD);
  await devices.getByRole("button", { name: t.password.submit }).click();
  // Not the message: with this answer, the layout around the page becomes that of Beat too, and starts anew.
  const hashes = before[0]!.map((row) => row.password_hash as string);
  await expect.poll(() => db`select email from "user" where password_hash <> all(${hashes})`).toEqual([{ email: member.email }]);
  await Promise.all(elsewhere.map((one) => one.close()));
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
