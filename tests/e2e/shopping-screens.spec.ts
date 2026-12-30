import { expect, type Page, test } from "@playwright/test";
import { addDays, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { db } from "./db";
import { everywhere, type Visit } from "./everywhere";
import { foodIn } from "./foods";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { correct, monday, NEW_LIST, planShopping, startList, sunday, tick, tickAll } from "./shopping";
import { API, gets, posts } from "./shopping-page";

test.describe.configure({ timeout: 600_000 });
test.use({ actionTimeout: 10_000 });

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
});

const sheet = (page: Page) => page.getByRole("dialog");
const enter = async (visit: Visit) => {
  await signIn(visit);
  await expect(visit.page).toHaveURL("/");
};
const open = async ({ page }: Visit, path = "/einkauf") => {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
};
// Whole names only: "Courge" is not "Courgette", and "Patata" is not "Patata dolce".
const line = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(`^${name}(?!\\p{L})`, "u") });
const more = ({ page, t }: Visit, name: string) =>
  page.getByRole("button", { name: new RegExp(`${fill(t.shopping.details, { amount: "@", name }).split("@")[1]!}$`) });
const close = async ({ page, t }: Visit) => {
  await page.getByRole("button", { name: t.actions.close }).click();
  await expect(sheet(page)).toHaveCount(0);
};

test("the list looks right from the first item to the last", async ({ browser }) => {
  await planShopping(kitchen);
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    const { ctx } = kitchen;
    await db`delete from shopping_list`;
    await db`delete from stock_change where reason = 'bought'`;
    await startList(ctx, addDays(sunday, -2), ["Geburtstagskerzen"]);
    await enter(visit);
    await open(visit);
    await expect(line(page, foodIn(t, "Kürbis"))).toBeVisible();
    await check("list");

    const days = page.getByRole("group", { name: t.shopping.onlyOneDay }).getByRole("button");
    await days.nth(3).click();
    await expect(line(page, foodIn(t, "Kürbis"))).toHaveCount(0);
    await check("list-one-day");
    await days.nth(3).click();

    await more(visit, foodIn(t, "Kürbis")).click();
    await expect(sheet(page)).toBeVisible();
    await check("list-item");
    await close(visit);
    await more(visit, foodIn(t, "Kartoffel")).click();
    await check("list-item-doubt");
    await close(visit);

    await line(page, foodIn(t, "Kürbis")).click();
    await line(page, foodIn(t, "Lauch")).click();
    await expect(line(page, foodIn(t, "Lauch"))).toBeChecked();
    await check("list-ticked");
    // On wide screens, the field is in sight all the time.
    const toField = page.getByRole("button", { name: t.shopping.note, exact: true });
    await ((await toField.isVisible()) ? toField : page.getByRole("textbox", { name: t.shopping.add })).click();
    await page.keyboard.type("Pflaster");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Zahnpasta");
    await check("list-adding");
    await page.keyboard.press("Enter");

    await tick(ctx, "Spinat").catch(() => {});
    await expect(page.getByRole("heading", { name: t.shopping.settled })).toBeVisible();
    await page.getByRole("heading", { name: t.shopping.settled }).scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(300);
    await check("list-bottom");
    await page.getByRole("button", { name: t.shopping.changeLastDay }).click();
    await check("list-last-day");
    await close(visit);

    await page.context().setOffline(true);
    await line(page, "Pflaster").click();
    await expect(page.getByText(t.shopping.trouble.unreachable)).toBeVisible();
    await check("list-offline");
    // With the connection back, it tries again by itself.
    await page.context().setOffline(false);
    await expect(page.getByText(t.shopping.trouble.unreachable)).toHaveCount(0);

    await tickAll(ctx);
    await open(visit);
    await expect(page.getByRole("heading", { name: t.shopping.done.title })).toBeVisible();
    await check("list-done");
  });
});

test("so do the states without anything to buy, and the way to a new list", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    const { ctx } = kitchen;
    await db`delete from shopping_list`;
    await db`delete from planned_meal`;
    await db`delete from recipe`;
    await db`delete from stock_change`;
    await enter(visit);
    await open(visit);
    await check("list-first-visit");
    await startList(ctx, todayInZurich());
    await open(visit);
    await check("list-nothing");
    await open(visit, "/einkauf/check");
    await check("new-list-empty");
    await db`delete from shopping_list`;

    await planShopping(kitchen);
    await open(visit);
    await expect(page.getByRole("heading", { name: t.shopping.first.title })).toBeVisible();
    await check("list-none-yet");
    await page.getByRole("link", { name: t.shopping.first.action }).click();
    await expect(page.getByRole("heading", { name: t.newList.title })).toBeVisible();
    await open(visit, NEW_LIST);
    await check("new-list");
    const say = (food: string, answer: string) => page.getByRole("group", { name: food, exact: true }).getByRole("button", { name: answer, exact: true }).click();
    await say(foodIn(t, "Apfel"), t.newList.enough);
    await say(foodIn(t, "Lauch"), t.newList.none);
    await say(foodIn(t, "Kartoffel"), t.newList.some);
    await expect(page.getByLabel(t.newList.howMuch)).toHaveValue("600");
    await check("new-list-answers");

    await startList(ctx, sunday, ["Kerzen"]);
    await tick(ctx, "Kürbis");
    await tick(ctx, "Kerzen");
    await db`update shopping_list set start_date = start_date - 10, end_date = ${addDays(todayInZurich(), -1)}`;
    await open(visit);
    await check("list-ended");
    for (let lists = 0; lists < 10; lists++) await startList(ctx);
    await open(visit, "/einkauf/frueher");
    await check("earlier-lists");
    await page.locator("main li a").last().click();
    await expect(page.getByRole("heading", { name: t.shopping.closed.bought, exact: true })).toBeVisible();
    await check("earlier-list");
    await startList(ctx, monday, ["Kerzen"]);
    await db`update shopping_list set created_at = created_at - interval '7 days' where closed_at is null`;
    await open(visit);
    await page.getByRole("link", { name: fill(t.shopping.newListUntil, { day: "" }).trim() }).scrollIntoViewIfNeeded();
    await check("list-old");
    await page.getByRole("button", { name: t.shopping.changeLastDay }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await check("list-old-last-day");
  });
});

test("so does what is said about ticks that are not saved", async ({ browser }) => {
  await planShopping(kitchen);
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await db`delete from shopping_list`;
    await db`delete from stock_change where reason = 'bought'`;
    await startList(kitchen.ctx);
    await enter(visit);
    await open(visit);
    // This phone has not noticed yet that there is another list, on which a part has been bought.
    await page.route(API, gets((route) => route.abort()));
    await startList(kitchen.ctx);
    await tick(kitchen.ctx, "Kürbis", "bought", 100);
    // With the first answer, the new list is there, and a tap would mean what stands on that one.
    const { promise: areTapped, resolve: release } = Promise.withResolvers<void>();
    await page.route(API, posts(async (route) => {
      await areTapped;
      await route.fallback();
    }));
    for (const name of ["Kürbis", "Broccoli", "Broccoli"]) await line(page, foodIn(t, name)).click();
    release();
    await expect(page.getByText(t.shopping.refusals.not_needed)).toBeVisible();
    await expect(page.getByText(t.shopping.refusals.list_closed)).toBeVisible();
    await expect(line(page, foodIn(t, "Kürbis"))).toHaveCount(2);
    await check("list-refused");
    await page.getByRole("button", { name: t.actions.dismiss }).click();

    // Somebody corrects an amount that this phone corrects as well.
    await page.unroute(API);
    await page.reload();
    await page.route(API, posts(async (route) => {
      await correct(kitchen.ctx, "Kürbis", 100, 700);
      await route.fallback();
      await page.unroute(API);
    }));
    await more(visit, foodIn(t, "Kürbis")).last().click();
    await sheet(page).getByLabel(t.shopping.grams).fill("600");
    await sheet(page).getByRole("button", { name: t.shopping.changeAmount }).click();
    await expect(page.getByRole("button", { name: t.actions.dismiss })).toBeVisible();
    await check("list-corrected-meanwhile");
    await page.getByRole("button", { name: t.actions.dismiss }).click();

    await page.route(API, (route) => route.abort());
    await line(page, foodIn(t, "Lauch")).click();
    await page.getByRole("link", { name: t.navigation.settings }).click();
    await page.getByRole("button", { name: t.actions.signOut }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await check("sign-out-question");
  });
});
