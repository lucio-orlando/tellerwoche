import { expect, type Page, type Route, test } from "@playwright/test";
import { messages } from "@/messages";
import type { ScanAnswer } from "@/server/products";
import { db } from "./db";
import { everywhere } from "./everywhere";
import { foodIn } from "./foods";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { addPackages, codeOf, isTakenBack, scanPage } from "./scan-page";
import { planShopping, startList, tick, tickAll } from "./shopping";
import { foodNamed } from "./swiss-week";
import { isInside, lookThrough, VIEWS } from "./views";

const [NEW, UNKNOWN, NO_SERVICE, LIMIT, LONG_LIMIT, NO_WEIGHT, LOST, REFUSED, SLOW] = Array.from({ length: 9 }, (_, place) => codeOf(500 + place));

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
  await addPackages(kitchen.ctx);
  await planShopping(kitchen);
  await startList(kitchen.ctx);
  await tick(kitchen.ctx, "Broccoli", "bought", 5000);
  await db`truncate rate_limit`;
});

type WithoutCode<T> = T extends unknown ? Omit<T, "code"> : never;

/** Known packages go to the server, and for every other state there is a code that brings it. */
async function answerFor(page: Page) {
  const rice = { id: await foodNamed("Reis"), name: "Reis" };
  const notReached = (reason: "limit" | "service", retryAfterSec: number) => ({ result: "not_reached" as const, reason, retryAfterSec });
  const answers: Record<string, WithoutCode<ScanAnswer>> = {
    [NEW!]: {
      result: "needs_food", name: "Bio Thai Hom Mali Jasminreis aus kontrolliertem Anbau", grams: 1000,
      per100g: { kcal: 350, protein: 7.2, carbs: 78 }, extras: { fibre: 1.4, saturatedFat: null }, suggestion: { ...rice, confidence: "fuzzy" },
    },
    [UNKNOWN!]: { result: "unknown" },
    [NO_SERVICE!]: notReached("service", 1),
    [LIMIT!]: notReached("limit", 50),
    [LONG_LIMIT!]: notReached("limit", 50_400),
    [NO_WEIGHT!]: { result: "needs_weight", product: { id: rice.id, name: "Quinoa bunt" }, food: rice },
  };
  await page.route("**/api/scan", async (route: Route) => {
    const code = route.request().postDataJSON().barcode as string;
    if (code === LOST) return route.abort();
    if (code === REFUSED) return route.fulfill({ status: 401, json: null });
    if (code === SLOW) return;
    const answer = answers[code];
    return answer ? route.fulfill({ json: { code, ...answer } }) : route.fallback();
  });
}

test("every state looks right", async ({ browser }) => {
  test.setTimeout(900_000);
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    const texts = t.scan;
    const scan = scanPage(page, t);
    await signIn(visit);
    await expect(page.getByRole("navigation", { name: t.navigation.label })).toBeVisible();
    await answerFor(page);
    await scan.open();
    await check("scan-empty");
    const named = { needsFood: "Bio Thai Hom Mali Jasminreis aus kontrolliertem Anbau", needsWeight: "Quinoa bunt" };

    for (const place of [0, 4, 6]) await scan.type(codeOf(place));
    await scan.type(codeOf(13));
    await expect(scan.line(foodIn(t, "Broccoli"))).toContainText("450 g");
    await check("scan-booked");
    await scan.button(texts.change, "Knospe Rüebli").click();
    await scan.button(texts.more, "Knospe Rüebli").click();
    await expect(scan.line("Knospe Rüebli")).toContainText("2 × 1 kg");
    await scan.line("Knospe Rüebli").scrollIntoViewIfNeeded();
    await check("scan-earlier");
    await page.evaluate(() => scrollTo(0, 0));
    let answer = () => {};
    await page.route("**/api/scan/*", async (route) => {
      await new Promise<void>((resolve) => (answer = resolve));
      await route.fallback();
    }, { times: 1 });
    await scan.button(texts.takeBack, foodIn(t, "Broccoli")).click();
    await expect(scan.line(foodIn(t, "Broccoli"))).toContainText(texts.takingBack);
    await check("scan-taking-back");
    answer();
    await isTakenBack(scan.line(foodIn(t, "Broccoli")), t);
    await check("scan-taken-back");

    for (const [name, code, text] of [
      ["new", NEW, texts.questions.needsFood], ["unknown", UNKNOWN, texts.questions.unknown], ["weight", NO_WEIGHT, texts.questions.needsWeight],
      ["limit", LIMIT, texts.questions.limitShort], ["long-limit", LONG_LIMIT, texts.questions.limitLong],
      ["signed-out", REFUSED, texts.failures.signedOut], ["lost", LOST, texts.failures.lost], ["service", NO_SERVICE, texts.questions.service],
    ] as const) {
      await scan.type(code!);
      await expect(page.getByRole("region", { name: texts.latest }).getByText(text)).toBeVisible();
      if (name === "service") await expect(page.getByRole("button", { name: new RegExp(`^${texts.askAgain}`) })).toBeVisible();
      await check(`scan-${name}`);
    }
    await scan.type("2100000012343");
    await check("scan-label");
    await scan.type(SLOW!);
    await expect(page.getByText(`${texts.waiting} …`)).toBeVisible();
    await check("scan-waiting-and-open");
    await page.getByRole("button", { name: texts.retryAll }).scrollIntoViewIfNeeded();
    await check("scan-open");

    await scan.button(texts.assign, named.needsFood).click();
    await expect(scan.sheet).toBeVisible();
    await check("sheet-suggestion");
    await scan.sheet.getByRole("searchbox").fill("Teig");
    await expect(scan.sheet.getByRole("listitem").first()).toBeVisible();
    await check("sheet-search");
    await scan.sheet.getByRole("searchbox").fill("xyzq");
    await expect(scan.sheet.getByText("xyzq")).toBeVisible();
    await check("sheet-nothing-found");
    await scan.sheet.getByRole("button", { name: t.actions.save }).click();
    await expect(scan.sheet.getByRole("alert")).toBeVisible();
    await scan.sheet.getByRole("button", { name: texts.sheet.ownFood }).click();
    await check("sheet-own-food");
    await scan.sheet.getByRole("button", { name: t.actions.save }).click();
    await expect(scan.sheet.getByLabel(t.goals.fields.fat, { exact: true })).toBeFocused();
    await check("sheet-own-food-missing");
    for (const nutrient of ["kcal", "protein", "fat", "carbs"] as const) await scan.sheet.getByLabel(t.goals.fields[nutrient], { exact: true }).fill("0");
    await scan.sheet.getByRole("button", { name: t.actions.save }).click();
    await expect(scan.sheet.getByRole("alert")).toHaveText(texts.sheet.zeroNutrients);
    await check("sheet-zeros");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await check("sheet-discard");
    await page.getByRole("button", { name: texts.sheet.discard }).click();
    await expect(scan.sheet).toHaveCount(0);
    await scan.button(texts.addWeight, named.needsWeight).click();
    await expect(scan.sheet).toBeVisible();
    await check("sheet-weight");
    await page.keyboard.press("Escape");
    await expect(scan.sheet).toHaveCount(0);

    await page.getByRole("navigation").getByRole("link", { name: t.navigation.stock, exact: true }).click();
    const isShown = async (title: string) => {
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      // The heading of the stock is there while the rest is still loading. Beside the list on a wide screen, the link has a longer name.
      const name = title === t.shopping.title && page.viewportSize()!.width > 1000 ? t.shopping.scan : texts.title;
      await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
    };
    await isShown(t.stock.title);
    await expect(page.getByRole("link", { name: texts.toScans })).toBeVisible();
    await check("stock-with-note");
    await page.getByRole("link", { name: t.navigation.shopping, exact: true }).click();
    await isShown(t.shopping.title);
    await check("list-header");
  });
});

test("the products and the ways to the scanner look right", async ({ browser }) => {
  test.setTimeout(600_000);
  await tickAll(kitchen.ctx);
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("navigation", { name: t.navigation.label })).toBeVisible();
    await page.goto("/einkauf");
    await expect(page.getByText(t.shopping.done.scan)).toBeVisible();
    await page.getByText(t.shopping.done.scan).scrollIntoViewIfNeeded();
    await check("list-done");
    await page.goto("/einstellungen/produkte");
    await expect(page.getByRole("button", { name: foodIn(t, "Broccoli") })).toBeVisible();
    await check("products");
    await page.getByRole("button", { name: foodIn(t, "Broccoli") }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await check("products-sheet");
    await page.goto("/einstellungen");
    await page.getByText(t.productSource.privacy).scrollIntoViewIfNeeded();
    await check("settings-credit");
  });
  await db`delete from product`;
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("navigation", { name: t.navigation.label })).toBeVisible();
    await page.goto("/einstellungen/produkte");
    await expect(page.getByText(t.products.empty)).toBeVisible();
    await check("products-empty");
  });
});

/** Words in the names of the lines that go on in the next row. A number is none, and has no place where it could break. */
const brokenWords = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main li h3")].flatMap((heading) => {
      const text = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT).nextNode()!;
      return [...text.textContent!.matchAll(/\p{L}+/gu)].flatMap(({ 0: word, index }) => {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        return range.getClientRects().length > 1 ? [word] : [];
      });
    }),
  );

for (const view of VIEWS) {
  test(`nothing is cut off on ${view.name}`, async ({ page }) => {
    test.setTimeout(120_000);
    const t = messages.en;
    const texts = t.scan;
    const scan = scanPage(page, t);
    await answerFor(page);
    await lookThrough(page, view);
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await scan.open();
    const look = async (name: string, scope: string) => {
      if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/narrow-${name}-${view.width}-${view.text}.png`, animations: "disabled" });
      await isInside(page, scope);
    };
    for (const code of [codeOf(6), NEW!, NO_WEIGHT!, LOST!, REFUSED!, codeOf(4)]) await scan.type(code);
    await expect(scan.line("Knospe Rüebli")).toContainText("1 kg");
    await look("scan", "main");
    if (view.width >= 320) expect(await brokenWords(page)).toEqual([]);
    await scan.button(texts.change, "Festkochende Kartoffeln").click();
    await look("scan-earlier", "main");
    await scan.button(texts.assign, "Bio Thai Hom Mali Jasminreis aus kontrolliertem Anbau").click();
    await look("sheet", "[role=dialog]");
    await scan.sheet.getByRole("button", { name: texts.sheet.ownFood }).click();
    await scan.sheet.getByRole("button", { name: t.actions.save }).click();
    await expect(scan.sheet.getByLabel(t.goals.fields.fat, { exact: true })).toBeFocused();
    await look("sheet-own-food", "[role=dialog]");
    await page.goto("/einstellungen/produkte");
    // Before the scripts are there, a tap opens nothing.
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: foodIn(t, "Broccoli") })).toBeVisible();
    await look("products", "main");
    await page.getByRole("button", { name: foodIn(t, "Broccoli") }).click();
    await look("products-sheet", "[role=dialog]");
    await page.goto("/vorrat");
    await expect(page.getByRole("link", { name: texts.title })).toBeVisible();
    await look("stock", "main");
    await page.goto("/einkauf");
    await expect(page.getByRole("link", { name: texts.title })).toBeVisible();
    await look("list", "main");
  });
}
