import { expect, type Page, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { admin, member, NEW_PASSWORD } from "./app";
import { db } from "./db";
import { createHousehold, expireConfirmations, signIn } from "./household";
import { HIDDEN_GOALS } from "./server-log";

const t = messages.en;
let people: Awaited<ReturnType<typeof createHousehold>>;

test.beforeEach(async () => {
  people = await createHousehold();
});

async function arrive(page: Page, login = admin) {
  await signIn({ page, t }, login);
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
}

/** Everything the server sends to a page from now on: documents, page data and answers of actions. */
function record(page: Page) {
  const bodies: Promise<string>[] = [];
  page.on("response", (response) => {
    if (["document", "fetch"].includes(response.request().resourceType())) {
      bodies.push(response.text().catch(() => ""));
    }
  });
  return async () => (await Promise.all(bodies)).join("\n");
}

test("hidden goals never reach the browser of anyone else", async ({ page }) => {
  const isIn = (sent: string) => Object.values(HIDDEN_GOALS).map((goal) => new RegExp(`(?<!\\w)${goal}(?!\\w)`).test(sent));
  const { kcal, protein, fat, carbs } = HIDDEN_GOALS;
  await db`
    update person set goal_kcal = ${kcal}, goal_protein = ${protein}, goal_fat = ${fat}, goal_carbs = ${carbs}
    where id = ${people.beat}`;
  await arrive(page);
  const hidden = record(page);
  const { beat, mia } = people;
  for (const path of ["", "/ziele", "/profil", "/personen", `/personen/${mia}`, `/personen/${beat}`, "/aktivitaet"]) {
    await page.goto(`/einstellungen${path}`);
    await page.waitForLoadState("networkidle");
  }
  // Even an administrator who points the form for Mia at Beat learns nothing.
  await page.goto(`/einstellungen/personen/${mia}`, { waitUntil: "networkidle" });
  const owner = page.locator("form", { has: page.getByLabel(t.goals.fields.kcal) }).locator("[name=personId]");
  await owner.evaluate((input: HTMLInputElement, id) => (input.value = id), beat);
  await page.getByLabel(t.goals.fields.fat).fill("5");
  await page.getByLabel(t.fields.name, { exact: true }).fill("Berta");
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.getByText(t.errors.forbidden)).toBeVisible();
  expect(await db`select name, goal_fat from person where id = ${beat}`).toEqual([{ name: "Beat", goal_fat: fat }]);
  expect(isIn(await hidden())).toEqual([false, false, false, false]);

  await db`update person set goals_visible = true where id = ${beat}`;
  const visible = record(page);
  await page.goto("/einstellungen/personen");
  await expect(page.getByText("13,471 kcal")).toBeVisible();
  expect(isIn((await visible()).replace("13,471", "13471").replace("1,733", "1733").replace("3,557", "3557"))).toEqual([
    true,
    true,
    true,
    true,
  ]);
});

test("the switch for one's own goals saves at once", async ({ page }) => {
  await arrive(page, member);
  await page.goto("/einstellungen/ziele");
  const toggle = page.getByRole("switch", { name: t.goals.visible });
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toHaveAccessibleDescription(t.goals.notSecret);
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect.poll(() => db`select goals_visible from person where id = ${people.beat}`).toEqual([{ goals_visible: true }]);
  await page.reload();
  await expect(toggle).toBeChecked();

  await db`alter table person rename column goals_visible to gone`;
  try {
    await toggle.click();
    await expect(page.getByRole("alert").filter({ hasText: t.errors.unavailable })).toBeVisible();
    await expect(toggle).toBeChecked();
  } finally {
    await db`alter table person rename column gone to goals_visible`;
  }
});

test("members see the people, but cannot manage them", async ({ page }) => {
  await arrive(page, member);
  await page.goto("/einstellungen/personen");
  await expect(page.getByText("Mia")).toBeVisible();
  await expect(page.getByRole("link", { name: "Mia" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: t.people.inviteSubmit })).toHaveCount(0);
  await page.goto(`/einstellungen/personen/${people.mia}`);
  await expect(page.getByRole("heading", { name: t.notFound.title })).toBeVisible();
});

test("an added person gets goals and then a login of their own", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await arrive(page);
  await page.goto("/einstellungen/personen");
  await page.getByLabel(t.fields.name).fill("Leo");
  await page.getByRole("button", { name: t.people.addSubmit }).click();
  await expect(page.getByRole("heading", { name: "Leo", level: 1 })).toBeVisible();
  await page.getByLabel(t.goals.fields.kcal).fill("1500");
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.getByText(t.success.saved)).toBeVisible();

  const invite = page.getByRole("button", { name: t.people.inviteSubmit });
  await invite.click();
  const link = await page.getByLabel(t.link.label, { exact: true }).inputValue();
  await page.getByRole("button", { name: t.actions.copy }).click();
  await expect(page.getByRole("button", { name: t.actions.copied })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(invite).toBeFocused();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await expect(guest.getByText(`${t.invitation.about} ${fill(t.invitation.forPerson, { name: "Leo" })}`)).toBeVisible();
  await expect(guest.getByLabel(t.fields.name)).toHaveValue("Leo");
  await guest.getByLabel(t.fields.email).fill("leo@example.ch");
  await guest.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await guest.getByRole("button", { name: t.invitation.submit }).click();
  await expect(guest.getByRole("status")).toHaveText(t.login.done.invitation);
  await signIn({ page: guest, t }, { ...admin, email: "leo@example.ch" });
  await expect(guest.getByRole("heading", { name: fill(t.welcome.greeting, { name: "Leo" }) })).toBeVisible();
  await guest.context().close();
});

test("an invitation can be withdrawn, and asks first", async ({ page, browser }) => {
  await arrive(page);
  await page.goto("/einstellungen/personen");
  await page.getByRole("button", { name: t.people.inviteSubmit }).click();
  // It says what for, also to somebody who has no name here yet.
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(await page.getByLabel(t.link.label, { exact: true }).inputValue());
  await expect(guest.getByText(t.invitation.about, { exact: true })).toBeVisible();
  await guest.context().close();
  await page.getByRole("button", { name: t.actions.close }).click();
  const revoke = page.getByRole("button", { name: t.people.revoke });
  await revoke.click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("button", { name: t.actions.cancel }).click();
  await expect(revoke).toBeFocused();
  await revoke.click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.people.revoke }).click();
  await expect(page.getByRole("status").filter({ hasText: t.success.invitationRevoked })).toBeFocused();
  await expect(revoke).toHaveCount(0);
  expect(await db`select id from access_token`).toHaveLength(0);
});

test("removing a login asks, wants the password and then goes back to the people", async ({ page }) => {
  await arrive(page);
  await expireConfirmations();
  await page.goto(`/einstellungen/personen/${people.beat}`);
  await page.getByRole("button", { name: t.person.remove }).click();
  // Without a login, nobody decides any more who sees them.
  await expect(page.getByRole("alertdialog")).toContainText("anyone with admin rights can see the daily totals of Beat");
  await page.getByRole("alertdialog").getByRole("button", { name: t.person.remove }).click();
  const dialog = page.getByRole("dialog", { name: t.confirmation.title });
  await expect(dialog.getByLabel(t.fields.password, { exact: true })).toBeFocused();
  await dialog.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await dialog.getByRole("button", { name: t.confirmation.submit }).click();
  await expect(page.getByRole("status").filter({ hasText: t.success.loginRemoved })).toBeFocused();
  await expect(page).toHaveURL("/einstellungen/personen");
  await expect(page.getByRole("link", { name: `Beat ${t.people.noLogin}` })).toBeVisible();
  expect(await db`select email from "user"`).toEqual([{ email: admin.email }]);
});

test("removing a person says what goes and what stays, and wants the password", async ({ page }) => {
  await arrive(page);
  await expireConfirmations();
  await page.goto(`/einstellungen/personen/${people.mia}`);
  await page.getByRole("button", { name: t.person.leave }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Past meals keep the name and the values.");
  // She never had one.
  await expect(question).not.toContainText("account");
  await question.getByRole("button", { name: t.person.leave }).click();
  const dialog = page.getByRole("dialog", { name: t.confirmation.title });
  await dialog.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await dialog.getByRole("button", { name: t.confirmation.submit }).click();
  await expect(page.getByRole("status").filter({ hasText: t.success.personRemoved })).toBeFocused();
  await expect(page).toHaveURL("/einstellungen/personen");
  await expect(page.getByRole("link", { name: /Mia/ })).toHaveCount(0);
  expect(await db`select name from person where removed_at is not null`).toEqual([{ name: "Mia" }]);
});

test("of two forms that ask for the password at once, neither waits forever", async ({ page }) => {
  await arrive(page);
  await expireConfirmations();
  await page.goto(`/einstellungen/personen/${people.beat}`);
  const createLink = page.getByRole("button", { name: t.person.resetSubmit });
  const button = await createLink.elementHandle();
  await page.getByRole("button", { name: t.person.makeAdmin }).click();
  // Pressed at the same moment, before any dialog can keep people from the other button.
  const confirm = page.getByRole("alertdialog").getByRole("button", { name: t.person.makeAdmin });
  await confirm.evaluate((element: HTMLElement, other) => {
    (other as HTMLElement).click();
    element.click();
  }, button);
  const dialog = page.getByRole("dialog", { name: t.confirmation.title });
  await dialog.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await dialog.getByRole("button", { name: t.confirmation.submit }).click();
  await expect(page.getByText(t.success.saved)).toBeVisible();
  await expect(page.getByText(t.errors.confirmPassword)).toBeVisible();
  await expect(createLink).toBeEnabled();
  await expect(page.getByRole("button", { name: t.person.endAdmin })).toBeEnabled();
});

test("a password set with an administrator's link is announced to its owner", async ({ page, browser }) => {
  await arrive(page);
  await page.goto(`/einstellungen/personen/${people.beat}`);
  await page.getByRole("button", { name: t.person.resetSubmit }).click();
  const link = await page.getByLabel(t.link.label, { exact: true }).inputValue();
  const beat = await (await browser.newContext()).newPage();
  await beat.goto(link);
  await beat.getByLabel(t.fields.newPassword, { exact: true }).fill(NEW_PASSWORD);
  await beat.getByRole("button", { name: t.reset.submit }).click();
  await expect(beat.getByRole("status")).toHaveText(t.login.done.reset);
  await signIn({ page: beat, t }, { ...member, password: NEW_PASSWORD });
  await expect(beat.getByRole("region", { name: t.resetNotice.title })).toContainText("Anna created the link");
  await beat.context().close();
});
