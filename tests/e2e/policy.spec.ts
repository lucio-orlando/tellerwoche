import { readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { getClosedLists } from "@/server/shopping";
import { db } from "./db";
import { signIn } from "./household";
import { failOnViolations } from "./policy";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";
import { startList } from "./shopping";
import { cookbook } from "./swiss-week";
import { openDay } from "./week-page";

test.describe.configure({ timeout: 120_000 });

const t = messages.en;
const monday = addDays(mondayOf(todayInZurich()), 7);
const SECRET = "x".repeat(43);

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipe: string;
let planned: string;
test.beforeEach(async ({ context }) => {
  kitchen = await createKitchen();
  recipe = (await cookbook(kitchen.ctx)).magronen;
  planned = await saveMeal(kitchen.ctx, {
    type: "recipe", date: monday, slot: "abendessen", recipeId: recipe, eaters: [kitchen.anna, kitchen.beat], guests: 0, servingsToCook: 2,
  });
  await failOnViolations(context);
});

/** Nothing in these tests is meant to go wrong, so nothing may complain either. */
function failOnComplaints(page: Page) {
  page.on("console", (message) => {
    if (message.type() === "error") expect.soft(message.text(), page.url()).toBe("");
  });
  page.on("pageerror", (error) => expect.soft(error.message, page.url()).toBe(""));
}

/** The addresses of all pages, as the folders say. A new page is part of these tests by itself. */
const PAGES = readdirSync("src/app", { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|\/)page\.tsx$/.test(file))
  .map((file) => `/${file.split("/").slice(0, -1).filter((folder) => !folder.startsWith("(")).join("/")}`)
  .sort();

test("every page keeps to its policy and works", async ({ page }) => {
  const examples: Record<string, string> = {
    "/einladung/[token]": `/einladung/${SECRET}`,
    "/passwort/[token]": `/passwort/${SECRET}`,
    "/einstellungen/personen/[id]": `/einstellungen/personen/${kitchen.beat}`,
    "/plan/[id]/kochen": `/plan/${planned}/kochen`,
    "/rezepte/[id]": `/rezepte/${recipe}`,
    "/rezepte/[id]/bearbeiten": `/rezepte/${recipe}/bearbeiten`,
    "/rezepte/[id]/kochen": `/rezepte/${recipe}/kochen`,
    "/rezepte/[id]/pruefen": `/rezepte/${await importRecipe(kitchen.ctx, LEEK_PIE)}/pruefen`,
  };
  // The second list closes the first one.
  for (const endDate of [monday, addDays(monday, 6)]) await startList(kitchen.ctx, endDate);
  const [earlier] = await getClosedLists(kitchen.ctx);
  examples["/einkauf/frueher/[id]"] = `/einkauf/frueher/${earlier!.id}`;
  failOnComplaints(page);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  for (const path of PAGES) {
    const address = examples[path] ?? path;
    expect(address, "A page with a part that changes needs an example here").not.toContain("[");
    await page.goto(address);
    await expect(page.getByRole("heading").first(), path).toBeVisible();
    await expect(page.getByRole("heading", { name: t.error.title }), path).toHaveCount(0);
    // Only a page whose scripts have run knows its texts in the browser as well.
    await page.waitForFunction(() => Object.keys(document.querySelector("main")!).some((key) => key.startsWith("__react")));
    await page.waitForLoadState("networkidle");
  }
});

test("a sheet, a question, a switch, a dialog and another language keep to it as well", async ({ page }) => {
  failOnComplaints(page);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto(`/?woche=${monday}`);
  await openDay(page, monday);
  const meal = page.getByRole("region").getByRole("button", { name: /Älplermagronen/ });
  await meal.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  // The <style> element of the open sheet applies: the page behind it does not scroll.
  await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
  await sheet.getByRole("button", { name: t.plan.moreGuests }).click();
  await sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(meal).toContainText("1 guest");
  await page.getByRole("button", { name: fill(t.week.add, { day: "Monday" }) }).click();
  await expect(sheet.getByRole("searchbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  // On to the next page without loading it anew, so that it brings scripts of another answer.
  await page.getByRole("link", { name: t.navigation.settings }).click();
  await page.getByRole("link", { name: t.goals.title }).click();
  const visible = page.getByRole("switch");
  await expect(visible).toHaveAccessibleDescription(t.goals.notSecret);
  await expect(visible).not.toBeChecked();
  await visible.click();
  await expect(visible).toBeChecked();
  await expect.poll(async () => (await db`select goals_visible from person where id = ${kitchen.anna}`)[0]!.goals_visible).toBe(true);
  await page.reload();
  await expect(visible).toBeChecked();
  await visible.press("Space");
  await expect(visible).not.toBeChecked();
  await expect.poll(async () => (await db`select goals_visible from person where id = ${kitchen.anna}`)[0]!.goals_visible).toBe(false);

  await page.goto("/einstellungen/personen");
  await page.getByRole("button", { name: t.people.inviteSubmit }).click();
  const link = await page.getByRole("dialog").getByLabel(t.link.label, { exact: true }).inputValue();
  await page.getByRole("dialog").getByRole("button", { name: t.actions.close }).click();
  await page.getByRole("button", { name: t.people.revoke }).click();
  await expect(page.getByRole("alertdialog", { name: t.people.revokeTitle })).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: t.actions.cancel }).click();
  await page.goto(`/einstellungen/personen/${kitchen.beat}`);
  await page.getByRole("button", { name: t.person.remove }).click();
  await expect(page.getByRole("alertdialog")).toHaveAccessibleName(fill(t.person.removeTitle, { name: "Beat" }));
  await page.keyboard.press("Escape");

  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: t.invitation.title })).toBeVisible();
  await page.getByRole("button", { name: "Español" }).click();
  await expect(page.getByRole("heading", { level: 1, name: messages.es.invitation.title })).toBeVisible();
});

test("what somebody smuggles into a page does not run, send or lead anywhere", async ({ browser, baseURL }) => {
  // In a context that nobody watches, as here the policy has to be broken.
  // Or else the browser itself would keep the page from asking a server on this computer.
  const context = await browser.newContext({ baseURL, permissions: ["local-network-access"] });
  const page = await context.newPage();
  // Playwright also names requests that the browser never sends, so a real server has to tell.
  const arrived: string[] = [];
  const evil = createServer((request, response) => {
    arrived.push(request.url!);
    response.end();
  });
  await new Promise<void>((resolve) => evil.listen(0, "127.0.0.1", resolve));
  const EVIL = `http://127.0.0.1:${(evil.address() as AddressInfo).port}`;
  await page.addInitScript(() => {
    const refused: string[] = [];
    Object.assign(window, { refused, ran: [] });
    addEventListener("securitypolicyviolation", ({ effectiveDirective }) => refused.push(effectiveDirective));
  });
  const smuggled = `
    <base href="${EVIL}/">
    <script>ran.push("a script")</script>
    <script nonce="Z3Vlc3NlZA==">ran.push("a script with a guessed nonce")</script>
    <img src="/icon.svg" onload="ran.push('a handler')">
    <script src="${EVIL}/script.js"></script>
    <script src="/_next/static/own.js"></script>
    <style>input[name=password] { background: url(${EVIL}/style) }</style>
    <p style="position: fixed; inset: 0">Sign in here</p>
    <img src="${EVIL}/picture">
    <iframe src="${EVIL}/frame"></iframe>`;
  await page.route("**/login", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/<body[^>]*>/, (tag) => tag + smuggled) });
  });
  await page.goto("/login");
  await page.evaluate((evil) => {
    const form = Object.assign(document.createElement("form"), { action: `${evil}/form` });
    document.body.append(form);
    form.submit();
    void fetch(`${evil}/fetch`).catch(() => {});
    // Not `eval`, which the tools of the browser may always use.
    setTimeout("ran.push('a text')");
  }, EVIL);
  const refused = () => page.evaluate(() => [...new Set((window as unknown as { refused: string[] }).refused)].sort());
  await expect.poll(refused).toEqual([
    "base-uri", "connect-src", "form-action", "frame-src", "img-src", "script-src", "script-src-attr", "script-src-elem", "style-src-attr", "style-src-elem",
  ]);
  expect(await page.evaluate(() => (window as unknown as { ran: string[] }).ran)).toEqual([]);
  expect(arrived).toEqual([]);
  await context.close();
  evil.close();
});
