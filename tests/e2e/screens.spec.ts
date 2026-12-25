import { expect, type Page, test } from "@playwright/test";
import { type Messages, messages } from "@/messages";
import { admin, SETUP_TOKEN } from "./app";
import { db, emptyDatabase } from "./db";
import { everywhere, type Visit } from "./everywhere";

async function setUp(page: Page, t: Messages, setupToken: string) {
  await page.getByLabel(t.fields.setupToken, { exact: true }).fill(setupToken);
  await page.getByLabel(t.fields.householdName).fill("Zuhause");
  await page.getByLabel(t.fields.name, { exact: true }).fill(admin.name);
  await page.getByLabel(t.fields.email).fill(admin.email);
  await page.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: t.setup.submit }).click();
}

async function signIn({ page, t }: Pick<Visit, "page" | "t">) {
  await page.goto("/login");
  await page.getByLabel(t.fields.email).fill(admin.email);
  await page.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: t.login.submit }).click();
}

// The first test creates the household that the others use.
test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(emptyDatabase);

test("setup looks right and creates the household", async ({ browser, page }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    await page.goto("/setup");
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
  await expect(page).toHaveURL("/login");
});

test("the public screens look right", async ({ browser }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    await page.goto("/setup");
    await expect(page.getByText(t.errors.setupClosed)).toBeVisible();
    await check("setup-closed");
    await page.goto(`/einladung/${"x".repeat(43)}`);
    await check("invitation");
    await page.goto(`/passwort/${"x".repeat(43)}`);
    await check("reset");
    await page.goto("/login");
    await check("login");
    await page.getByLabel(t.fields.email).fill(admin.email);
    await page.getByLabel(t.fields.password, { exact: true }).fill("wrong");
    await page.getByRole("button", { name: t.login.submit }).click();
    await expect(page.getByRole("alert").filter({ hasText: t.errors.loginFailed })).toBeFocused();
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
    await page.getByRole("link", { name: t.login.startOver }).click();
    await expect(page.getByLabel(t.fields.email)).toBeVisible();
  });
  await db`update "user" set totp_enabled_at = null`;
});

test("the start page and its error look right", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("heading", { name: "Zuhause" })).toBeVisible();
    await expect(page.getByRole("link", { name: t.navigation.week })).toHaveAttribute("aria-current", "page");
    await check("home");

    await db`alter table household rename to household_gone`;
    try {
      await page.reload();
      await expect(page.getByRole("heading", { name: t.error.title })).toBeVisible();
      await expect(page.getByRole("link", { name: t.navigation.week })).toBeVisible();
      await check("error");
    } finally {
      await db`alter table household_gone rename to household`;
    }
    // Without the person, not even the navigation can be shown.
    await db`alter table person rename to person_gone`;
    try {
      await page.reload();
      await expect(page.getByRole("heading", { name: t.error.title })).toBeVisible();
      await expect(page.getByRole("navigation")).toHaveCount(0);
      await check("error-everywhere");
    } finally {
      await db`alter table person_gone rename to person`;
    }
    await page.getByRole("button", { name: t.error.retry }).click();
    await page.getByRole("button", { name: t.actions.signOut }).click();
    await expect(page).toHaveURL("/login");
  });
});

test("the language of the login applies from signing in until signing out", async ({ page }) => {
  await db`truncate rate_limit`;
  await db`update "user" set locale = 'es'`;
  await signIn({ page, t: messages.en });
  await expect(page.getByRole("link", { name: messages.es.navigation.week })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await page.getByRole("button", { name: messages.es.actions.signOut }).click();
  await expect(page.getByRole("heading", { name: messages.en.login.title })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await db`update "user" set locale = null`;
});

test("keyboard users can skip the navigation", async ({ page }) => {
  await db`truncate rate_limit`;
  await signIn({ page, t: messages.en });
  await expect(page.getByRole("heading", { name: "Zuhause" })).toBeVisible();
  const skip = page.getByRole("link", { name: messages.en.actions.skipToContent });
  await page.reload();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: messages.en.actions.signOut })).toBeFocused();
});

test("nothing sits under the notch of a phone held sideways", async ({ page }) => {
  await db`truncate rate_limit`;
  const insets = { left: 59, right: 59, bottom: 21 };
  const devTools = await page.context().newCDPSession(page);
  await devTools.send("Emulation.setSafeAreaInsetsOverride", { insets });
  const clearOfEdges = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    const isCovered = ({ left, right, bottom }: DOMRect) =>
      left < insets.left || right > width - insets.right || (bottom > height - insets.bottom && bottom <= height);
    const boxes = await page.locator("h1, p, a, button, input").evaluateAll((elements) =>
      elements
        .filter((element) => !element.closest(".not-focus-within\\:sr-only") && element.checkVisibility())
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
    await expect(page.getByRole("heading", { name: "Zuhause" })).toBeVisible();
    await clearOfEdges(width, height);
    await page.getByRole("button", { name: messages.en.actions.signOut }).click();
    await expect(page).toHaveURL("/login");
  }
});
