import { expect, type Page, test } from "@playwright/test";
import { FOOD_SOURCE } from "@/domain/food-source";
import { fill } from "@/i18n/format";
import type { Messages } from "@/messages";
import { totpCode } from "./authenticator";
import { admin, member } from "./app";
import { db } from "./db";
import { everywhere } from "./everywhere";
import { createHousehold, expireConfirmations, signIn } from "./household";

test.describe.configure({ mode: "serial", timeout: 240_000 });

let people: Awaited<ReturnType<typeof createHousehold>>;
test.beforeAll(async () => {
  people = await createHousehold();
  await db`update person set goal_kcal = 2600, goal_protein = 130, goals_visible = true where id = ${people.beat}`;
});

const heading = (page: Page, name: string) => expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

async function arrive(page: Page, t: Messages, who?: typeof member) {
  await signIn({ page, t }, who);
  await heading(page, t.week.current);
}

test("settings, name and goals look right", async ({ browser }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    await arrive(page, t);
    await page.getByRole("link", { name: t.navigation.settings }).click();
    await heading(page, t.settings.title);
    // On a phone, the way there is in the headers of the four places, and nowhere else.
    if (page.viewportSize()!.width < 900) await expect(page.getByRole("link", { name: t.navigation.settings })).toHaveCount(0);
    else await expect(page.getByRole("link", { name: t.navigation.settings })).toHaveAttribute("aria-current", "page");
    await check("settings");
    const source = page.getByRole("link", { name: FOOD_SOURCE.title });
    await expect(source).toHaveAttribute("href", FOOD_SOURCE.url);
    await expect(page.getByText(FOOD_SOURCE.publisher)).toBeVisible();
    await expect(page.getByText(t.foodSource.text)).toContainText("0 kcal");
    await expect(page.getByText(fill(t.settings.signedInAs, { email: admin.email }))).toBeVisible();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await check("food-source");

    await page.getByRole("link", { name: t.profile.title }).click();
    await heading(page, t.profile.title);
    await expect(page.getByRole("radio", { name: t.profile.followBrowser })).toBeChecked();
    await check("profile");

    await page.goto("/einstellungen/ziele");
    await page.getByLabel(t.goals.fields.kcal).fill("viel");
    await page.getByLabel(t.goals.fields.protein).fill("120");
    await page.getByRole("button", { name: t.actions.save }).click();
    await expect(page.getByLabel(t.goals.fields.kcal)).toBeFocused();
    await expect(page.getByLabel(t.goals.fields.kcal)).toHaveAccessibleDescription(t.errors.invalidGoals);
    await expect(page.locator("[aria-invalid]")).toHaveCount(1);
    await expect(page.getByLabel(t.goals.fields.kcal)).toHaveValue("viel");
    await check("goals-error");
    await page.getByLabel(t.goals.fields.kcal).fill("2’100");
    await page.getByRole("button", { name: t.actions.save }).click();
    await expect(page.getByRole("status").filter({ hasText: t.success.saved })).toBeFocused();
    await expect(page.getByLabel(t.goals.fields.kcal)).toHaveValue("2’100");
    await check("goals");
  });
});

test("the people look right", async ({ browser }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    await db`truncate access_token`;
    await arrive(page, t);
    await page.goto("/einstellungen/personen");
    await heading(page, t.people.title);
    await expect(page.getByRole("link", { name: "Beat" })).toBeVisible();
    await page.getByRole("button", { name: t.people.inviteSubmit }).click();
    await expect(page.getByRole("dialog", { name: t.link.invitation })).toBeVisible();
    await expect(page.getByLabel(t.link.label, { exact: true })).toHaveValue(/\/einladung\/[\w-]{43}$/);
    await check("invitation-link");
    await page.getByRole("button", { name: t.actions.close }).click();
    await expect(page.getByText(t.people.forNewPerson)).toBeVisible();
    await check("people");
    await page.getByRole("button", { name: t.people.revoke }).click();
    await expect(page.getByRole("alertdialog", { name: t.people.revokeTitle })).toBeVisible();
    await check("revoke-invitation");

    await page.goto(`/einstellungen/personen/${people.mia}`);
    await heading(page, "Mia");
    await check("person-without-login");
    await db`update "user" set totp_enabled_at = now() where email = ${member.email}`;
    await page.goto(`/einstellungen/personen/${people.beat}`);
    await heading(page, "Beat");
    await check("person");
    await page.getByRole("button", { name: t.person.remove }).click();
    await expect(page.getByRole("alertdialog")).toHaveAccessibleName(fill(t.person.removeTitle, { name: "Beat" }));
    await check("remove-login");
  });
  await db`update "user" set totp_enabled_at = null`;
});

test("password, devices and activity look right", async ({ browser }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    await db`truncate session, security_event`;
    await arrive(page, t);
    await db`
      insert into session (user_id, verifier_hash, rotated_at, confirmed_at, expires_at, user_agent, created_at)
      select id, agent, at, at, now() + interval '1 day', agent, at
      from "user", (values
        ('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1', timestamptz '2026-03-02 19:05+01'),
        ('curl/8.7.1', timestamptz '2026-02-28 08:30+01')
      ) as seen (agent, at)
      where email = 'anna@example.ch'`;
    await db`
      insert into security_event (type, household_id, person_id, actor_id, address, created_at)
      select type, household_id, id, case when type = 'reset_link_created' and at > now() - interval '3 hours' then ${people.anna}::uuid end, address, at
      from person, (values
        ('login_failed', '2001:db8:85a3:8d3:1319:8a2e:370:7348', now() - interval '1 second'),
        ('login_failed', '203.0.113.7', now() - interval '2 seconds'),
        ('login_failed', '203.0.113.8', now() - interval '3 seconds'),
        ('reset_link_created', null, now() - interval '2 hours'),
        ('refresh_reused', '203.0.113.7', now() - interval '3 hours'),
        ('device_changed', '203.0.113.7', now() - interval '4 hours'),
        ('limit_reached', '203.0.113.7', now() - interval '4 hours'),
        -- With the command on the server.
        ('reset_link_created', null, now() - interval '5 hours'),
        ('two_factor_disabled_on_server', null, now() - interval '5 hours'),
        ('two_factor_disabled', null, now() - interval '6 hours')
      ) as happened (type, address, at)
      where name = 'Beat'`;

    await page.goto("/einstellungen/passwort");
    await heading(page, t.password.title);
    await check("password");
    await page.goto("/einstellungen/geraete");
    await expect(page.getByText(t.devices.unknown)).toBeVisible();
    await check("devices");
    await page.goto("/einstellungen/aktivitaet");
    await expect(page.getByRole("listitem").filter({ hasText: t.events.refresh_reused })).toContainText(t.activity.about.refresh_reused);
    await expect(page.getByRole("listitem").filter({ hasText: t.events.reset_link_created })).toContainText([fill(t.activity.by, { name: "Anna" }), t.activity.byServer]);
    const turnedOff = page.getByRole("listitem").filter({ hasText: t.events.two_factor_disabled });
    await expect(turnedOff).toContainText([t.activity.byServer, "Beat"]);
    // Whoever has done it themselves.
    await expect(turnedOff.last()).not.toContainText(t.activity.byServer);
    await check("activity");

    await expireConfirmations();
    await page.goto("/einstellungen/passwort");
    await page.getByLabel(t.fields.newPassword, { exact: true }).fill("another long password");
    await page.getByRole("button", { name: t.password.submit }).click();
    await expect(page.getByRole("dialog", { name: t.confirmation.title })).toBeVisible();
    await page.getByLabel(t.fields.password, { exact: true }).fill("wrong");
    await page.getByRole("button", { name: t.confirmation.submit }).click();
    await expect(page.getByLabel(t.fields.password, { exact: true })).toBeFocused();
    await expect(page.getByText(t.errors.wrongPassword)).toBeVisible();
    await check("confirmation");
  });
});

test("an administrator without two-factor login is encouraged to set it up, until they put that away", async ({ browser }) => {
  await db`update "user" set totp_enabled_at = null, totp_removed_at = null, reset_link_by = null, reset_link_at = null`;
  await everywhere(browser, async ({ page, t, check }) => {
    const notice = page.getByRole("region", { name: t.twoFactor.advised });
    await arrive(page, t);
    await expect(notice).toHaveCount(0);
    // Put away by `signIn`. Another browser asks again.
    await page.context().clearCookies({ name: "two_factor_later" });
    await page.goto("/einstellungen");
    // It comes before the rest of the page.
    await expect(notice).toBeVisible();
    await heading(page, t.settings.title);
    await check("two-factor-advised");
    await notice.getByRole("link", { name: t.twoFactor.start }).click();
    await expect(page).toHaveURL("/einstellungen/zwei-faktor");
    await expect(page.getByRole("button", { name: t.twoFactor.start })).toBeVisible();
    await expect(notice).toHaveCount(0);
    await page.goto("/rezepte");
    await notice.getByRole("button", { name: t.twoFactor.later }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole("main")).toBeFocused();
    await page.goto("/einstellungen");
    await expect(notice).toHaveCount(0);

    // Before somebody else gets the same rights.
    await page.goto(`/einstellungen/personen/${people.beat}`);
    await page.getByRole("button", { name: t.person.makeAdmin }).click();
    await expect(page.getByRole("alertdialog")).toContainText(fill(t.person.makeAdminTwoFactor, { name: "Beat" }));
    await check("make-admin");
    await page.context().clearCookies();
    await arrive(page, t, member);
    await page.context().clearCookies({ name: "two_factor_later" });
    await page.goto("/einstellungen");
    await expect(page.getByRole("heading", { name: t.settings.title })).toBeVisible();
    await expect(notice).toHaveCount(0);
  });
});

test("whoever seems to have lost the password to somebody is told so before anything else", async ({ browser }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    await db`update "user" set totp_enabled_at = null, totp_removed_at = now(), reset_link_by = null, reset_link_at = null`;
    await db`
      insert into rate_limit (key, attempts, expires_at)
      select 'notice:password-known:' || id, array[now()], now() + interval '1 day' from "user" where email = ${admin.email}`;
    await arrive(page, t);
    const notice = page.getByRole("region", { name: t.passwordNotice.title });
    await expect(page.getByRole("region").filter({ has: page.getByRole("button", { name: t.actions.dismiss }) }).first()).toHaveAccessibleName(t.passwordNotice.title);
    await db`update "user" set totp_removed_at = null`;
    await page.goto("/einstellungen");
    await expect(notice).toBeVisible();
    await heading(page, t.settings.title);
    await check("password-known");
    await notice.getByRole("link", { name: t.password.title }).click();
    await expect(page).toHaveURL("/einstellungen/passwort");
    await expect(notice).toHaveCount(0);
    await page.goto("/rezepte");
    await notice.getByRole("button", { name: t.actions.dismiss }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole("main")).toBeFocused();
  });
});

test("two-factor login looks right from setup to renewal", async ({ browser }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    await db`
      update "user" set totp_secret = null, totp_enabled_at = null, totp_last_step = null, totp_removed_at = now(),
        reset_link_by = 'Beat', reset_link_at = '2026-03-02 19:05+01'`;
    await arrive(page, t);
    await expect(page.getByRole("heading", { name: t.twoFactor.removed })).toBeVisible();
    await check("two-factor-removed");
    await page.getByRole("button", { name: t.actions.dismiss }).first().click();
    await expect(page.getByRole("heading", { name: t.twoFactor.removed })).toHaveCount(0);
    await expect(page.getByRole("main")).toBeFocused();
    await expect(page.getByRole("heading", { name: t.resetNotice.title })).toBeVisible();
    await check("password-reset");
    await page.getByRole("button", { name: t.actions.dismiss }).click();
    await expect(page.getByRole("heading", { name: t.resetNotice.title })).toHaveCount(0);
    await expect(page.getByRole("main")).toBeFocused();

    await page.goto("/einstellungen/zwei-faktor");
    await check("two-factor-off");
    await page.getByRole("button", { name: t.twoFactor.start }).click();
    await expect(page.getByRole("img", { name: t.twoFactor.qrCode })).toBeVisible();
    await check("two-factor-scan");
    await page.getByRole("textbox", { name: t.fields.code }).fill(totpCode(await page.getByRole("definition").innerText()));
    await page.getByRole("button", { name: t.twoFactor.confirm }).click();
    await expect(page.getByRole("heading", { name: t.twoFactor.codes })).toBeVisible();
    await check("two-factor-codes");
    await page.getByRole("link", { name: t.navigation.week }).click();
    await expect(page.getByRole("alertdialog", { name: t.twoFactor.leaveTitle })).toBeVisible();
    await check("two-factor-leave");
    await page.getByRole("button", { name: t.actions.cancel }).click();
    await page.getByRole("button", { name: t.twoFactor.codesDone }).click();
    await expect(page.getByRole("button", { name: t.twoFactor.turnOff })).toBeVisible();
    await check("two-factor-on");
    await page.getByRole("button", { name: t.twoFactor.renew }).click();
    await expect(page.getByRole("alertdialog", { name: t.twoFactor.renewTitle })).toBeVisible();
    await check("two-factor-renew");
  });
  await db`update "user" set totp_secret = null, totp_enabled_at = null, totp_last_step = null`;
});
