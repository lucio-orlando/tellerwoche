import { expect, type Page, test } from "@playwright/test";
import { dateOf, todayInZurich, weekdayOf } from "@/domain/dates";
import { fill, formatDate } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";
import { type Messages, messages } from "@/messages";
import { admin, SETUP_TOKEN } from "./app";
import { db, emptyDatabase } from "./db";
import { everywhere } from "./everywhere";
import { signIn, signOut } from "./household";

async function setUp(page: Page, t: Messages, setupToken: string) {
  await page.getByLabel(t.fields.setupToken, { exact: true }).fill(setupToken);
  await page.getByLabel(t.fields.householdName).fill("Zuhause");
  await page.getByLabel(t.fields.name, { exact: true }).fill(admin.name);
  await page.getByLabel(t.fields.email).fill(admin.email);
  await page.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: t.setup.submit, exact: true }).click();
}

// The first test creates the household that the others use.
test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(emptyDatabase);

test("setup looks right and creates the household", async ({ browser, page }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    // Where whoever opens the bare address of a new installation arrives.
    await page.goto("/");
    await expect(page).toHaveURL("/setup");
    await check("setup");
    await setUp(page, t, "wrong");
    await expect(page.getByLabel(t.fields.setupToken, { exact: true })).toBeFocused();
    await expect(page.getByLabel(t.fields.setupToken, { exact: true })).toHaveAccessibleDescription(
      `${t.errors.invalidSetupToken} ${t.fields.setupTokenHint}`,
    );
    await expect(page.getByLabel(t.fields.email)).toHaveValue(admin.email);
    await check("setup-error");
  });

  await db`truncate rate_limit`;
  await page.goto("/setup");
  await setUp(page, messages.en, SETUP_TOKEN);
  await expect(page).toHaveURL("/login?done=setup");
  await expect(page.getByRole("status")).toHaveText(messages.en.login.done.setup);
});

test("the public screens look right", async ({ browser }) => {
  await db`
    insert into access_token (household_id, user_id, kind, token_hash, expires_at)
    select p.household_id, case when kind = 'reset' then p.user_id end, kind, encode(sha256(token::bytea), 'hex'), now() + interval '1 day'
    from person p, (values ('invite', 'invitation'), ('reset', 'reset')) as link (kind, token)`;
  await everywhere(browser, async ({ page, t, check }) => {
    await page.goto("/setup");
    await expect(page.getByText(t.errors.setupClosed)).toBeVisible();
    await check("setup-closed");
    // Before anybody has filled in a form for nothing.
    for (const [path, name] of [["einladung", "invitation"], ["passwort", "reset"]] as const) {
      await page.goto(`/${path}/${"x".repeat(43)}`);
      await expect(page.getByText(t.errors.invalidLink)).toBeVisible();
      await expect(page.getByRole("textbox")).toHaveCount(0);
      await expect(page.getByRole("link", { name: t.actions.toLogin })).toBeVisible();
      await check(`${name}-dead`);
      await page.goto(`/${path}/${name}`);
      await expect(page.getByLabel(name === "reset" ? t.fields.newPassword : t.fields.password, { exact: true })).toBeVisible();
      await check(name);
    }
    await page.goto("/login");
    // The day by its name, not only by its colour.
    const locale = (await page.locator("html").getAttribute("lang")) as Locale;
    const today = dateOf(todayInZurich());
    const day = page.getByRole("banner");
    await expect(day).toContainText(fill(t.today, { day: formatDate(today, locale, { weekday: "long" }) }));
    await expect(day).toHaveAttribute("data-day", String(weekdayOf(today)));
    await expect(day).toHaveAttribute("data-today", "true");
    await check("login");
    await page.goto("/login?done=invitation");
    await expect(page.getByRole("status")).toHaveText(t.login.done.invitation);
    await check("login-done");
    await page.getByLabel(t.fields.email).fill(admin.email);
    await page.getByLabel(t.fields.password, { exact: true }).fill("wrong");
    await page.getByRole("button", { name: t.login.submit }).click();
    await expect(page.getByRole("alert").filter({ hasText: t.errors.loginFailed })).toBeFocused();
    await expect(page.getByRole("status")).toHaveCount(0);
    await check("login-error");
    await page.goto("/gibt-es-nicht");
    await expect(page.getByRole("heading", { name: t.notFound.title })).toBeVisible();
    await check("not-found");
  });
});

test("the second step looks right", async ({ browser }) => {
  await db`update "user" set totp_enabled_at = now()`;
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByLabel(t.fields.code)).toBeFocused();
    await check("code");
    for (let attempt = 1; attempt <= 2; attempt++) {
      await page.getByLabel(t.fields.code).fill("000000");
      await page.getByRole("button", { name: t.login.codeSubmit }).click();
      await expect(page.getByText(t.errors.invalidCode)).toBeVisible();
      await expect(page.getByLabel(t.fields.code)).toHaveValue("");
      await expect(page.getByLabel(t.fields.code)).toBeFocused();
    }
    await check("code-error");
    await db`update rate_limit set attempts = array_fill(now(), array[30]) where key like 'code:%:day'`;
    await page.getByLabel(t.fields.code).fill("000000");
    await page.getByRole("button", { name: t.login.codeSubmit }).click();
    await expect(page.getByText(t.errors.tooManyCodes)).toBeVisible();
    await check("code-blocked");
    await page.getByRole("link", { name: t.login.startOver }).click();
    await expect(page.getByLabel(t.fields.email)).toBeVisible();
  });
  await db`update "user" set totp_enabled_at = null`;
});

test("the welcome asks once, without suggesting an answer", async ({ browser, page }) => {
  await everywhere(browser, async (visit) => {
    const { page, check } = visit;
    await signIn(visit);
    await expect(page).toHaveURL("/willkommen");
    await expect(page.getByRole("heading", { name: admin.name })).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(2);
    await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
    await check("welcome");
  });

  const t = messages.en;
  await db`truncate rate_limit`;
  await signIn({ page, t });
  await expect(page).toHaveURL("/willkommen");
  // A link to another page does not have to wait for the answer.
  await page.goto("/einstellungen");
  await expect(page.getByRole("heading", { name: t.settings.title })).toBeVisible();
  await page.goto("/willkommen");
  await page.getByRole("radio", { name: t.welcome.no }).check();
  await page.getByRole("button", { name: t.welcome.submit }).click();
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  expect(await db`select goals_visible from person`).toEqual([{ goals_visible: false }]);
  await page.goto("/willkommen");
  await expect(page).toHaveURL("/");
});

test("the start page and its error look right", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
    await expect(page.getByRole("link", { name: t.navigation.week, exact: true })).toHaveAttribute("aria-current", "page");
    await check("home");

    const settings = page.getByRole("link", { name: t.navigation.settings, exact: true });
    await page.goto("/rezepte");
    await expect(page.getByRole("heading", { level: 1, name: t.recipes.title })).toBeVisible();
    const usual = await settings.boundingBox();
    await db`alter table planned_meal rename to planned_meal_gone`;
    try {
      await page.goto("/");
      await expect(page.getByRole("heading", { name: t.error.title })).toBeVisible();
      await expect(page.getByRole("link", { name: t.navigation.week, exact: true })).toBeVisible();
      // The settings are where they always are.
      await expect(settings).toHaveCount(1);
      expect(await settings.boundingBox()).toEqual(usual);
      await check("error");
    } finally {
      await db`alter table planned_meal_gone rename to planned_meal`;
    }
    // Without the person, not even the navigation can be shown.
    await db`alter table person rename to person_gone`;
    try {
      await page.reload();
      await expect(page.getByRole("heading", { name: t.error.title })).toBeVisible();
      await expect(page.getByRole("navigation")).toHaveCount(0);
      await expect(settings).toHaveCount(0);
      await check("error-everywhere");
    } finally {
      await db`alter table person_gone rename to person`;
    }
    await page.getByRole("button", { name: t.error.retry }).click();
    await signOut({ page, t });
  });
});

test("the language of the login applies from signing in until signing out", async ({ page }) => {
  await db`truncate rate_limit`;
  await db`update "user" set locale = 'es'`;
  await signIn({ page, t: messages.en });
  await expect(page.getByRole("link", { name: messages.es.navigation.week, exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await signOut({ page, t: messages.es });
  await expect(page.getByRole("heading", { name: messages.en.login.title })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await db`update "user" set locale = null`;
});

test("keyboard users can skip the navigation", async ({ page }) => {
  await db`truncate rate_limit`;
  await signIn({ page, t: messages.en });
  await expect(page.getByRole("heading", { level: 1, name: messages.en.week.current })).toBeVisible();
  const skip = page.getByRole("link", { name: messages.en.actions.skipToContent });
  await page.reload();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.goto("/einstellungen");
  // Until then there is another main, which only says that the page is loading.
  await expect(page.getByRole("heading", { level: 1, name: messages.en.settings.title })).toBeVisible();
  await page.getByRole("main").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: messages.en.settings.theme.light })).toBeFocused();
});

test("nothing sits under the notch of a phone held sideways", async ({ page }) => {
  await db`truncate rate_limit`;
  const insets = { left: 59, right: 59, bottom: 21 };
  const devTools = await page.context().newCDPSession(page);
  await devTools.send("Emulation.setSafeAreaInsetsOverride", { insets });
  const clearOfEdges = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    // On the way there, any line of a page that scrolls may lie at the lower edge. At its end, none may, but for the
    // fraction of a pixel by which the browser does not scroll.
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const isCovered = ({ left, right, bottom }: DOMRect) =>
      left < insets.left || right > width - insets.right || (Math.floor(bottom) > height - insets.bottom && bottom <= height);
    const boxes = await page.locator("h1, p, a, button, input").evaluateAll((elements) =>
      elements
        .filter((element) => !element.closest(".not-focus-within\\:sr-only") && element.checkVisibility({ visibilityProperty: true }))
        .map((element) => ({ text: element.outerHTML.slice(0, 80), box: element.getBoundingClientRect().toJSON() })),
    );
    expect(boxes.length).toBeGreaterThan(3);
    expect(boxes.filter(({ box }) => isCovered(box)).map(({ text }) => text), `${width}x${height}`).toEqual([]);
  };
  // Below and above the width at which the layout changes.
  for (const [width, height] of [[844, 390], [956, 440]] as const) {
    await page.goto("/login");
    await clearOfEdges(width, height);
    await signIn({ page, t: messages.en });
    await expect(page.getByRole("heading", { level: 1, name: messages.en.week.current })).toBeVisible();
    await clearOfEdges(width, height);
    await signOut({ page, t: messages.en });
  }
});
