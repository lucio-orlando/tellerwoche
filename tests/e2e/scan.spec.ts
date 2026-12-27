import { expect, type Page, type Route, test } from "@playwright/test";
import { messages } from "@/messages";
import { updateFoodPrefs } from "@/server/foods";
import { admin, member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { addNotch, goThrough, isHidden, loseMilk, PLACES_TO_LOOK, PLACES_WITH_A_NOTE } from "./in-sight";
import { fillPantry } from "./pantry";
import { createKitchen } from "./recipes";
import {
  addPackages, addProduct, codeOf, isTakenBack, NEW_OATS, NEW_SPREAD, NOT_REACHED, PACKAGES, scanPage, scansOf, SHOP_LABEL, UNKNOWN,
} from "./scan-page";
import { itemNamed, planShopping, startList, tick, tickAll } from "./shopping";
import { foodNamed } from "./swiss-week";
import { shortestRest } from "./syllables";
import { lookThrough } from "./views";

test.describe.configure({ timeout: 90_000 });

const t = messages["de-CH"];
const texts = t.scan;
const API = "**/api/scan";
const RICE = codeOf(0);
const RICE_NAME = PACKAGES[0][0];
test.use({ locale: "de-DE" });

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  await addPackages(kitchen.ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

/** What screen readers hear came of the scans, whether or not it took long. */
const results = async (page: Page) => (await spoken(page)).filter((text) => text !== t.scanner.counted);
/** Lets the server do its work, and loses the answer. */
const loseAnswer = async (route: Route) => {
  await route.fetch();
  await route.abort();
};
const spoken = (page: Page) => page.getByRole("main").locator("> div > [role=status], [role=status][aria-atomic=false]").last().locator("p").allInnerTexts();

test("fifteen known packages in a row are in the stock, and the list is ticked", async ({ page }) => {
  await planShopping(kitchen);
  await startList(kitchen.ctx);
  const scan = scanPage(page, t);
  await scan.open();
  const began = Date.now();
  for (const [place] of PACKAGES.entries()) await scan.type(codeOf(place));
  await expect.poll(async () => (await db`select count(*)::int from product_scan`)[0]!.count, { timeout: 20_000 }).toBe(15);
  console.log(`Fifteen packages took ${Date.now() - began} ms`);
  const lines = await scan.lines();
  expect(lines).toHaveLength(15);
  // The newest first, each with its name, its weight and what happened to the list.
  expect(lines.map((text) => text.split("\n")[0])).toEqual(PACKAGES.map(([name]) => name).toReversed());
  await expect(scan.line("Broccoli")).toContainText(`450 g, ${texts.effects.ticked}`);
  await expect(scan.line("Haferflocken fein")).toContainText("500 g, ");
  expect((await itemNamed(kitchen.ctx, "Broccoli")).state).toBe("bought");
  await expect(page.getByText(texts.waiting)).toHaveCount(0);
  await expect(scan.number).toBeFocused();
});

test("one more, one less and taking back say which product, and the list follows", async ({ page }) => {
  await planShopping(kitchen);
  await startList(kitchen.ctx);
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(codeOf(13));
  const line = scan.line("Broccoli");
  await expect(line).toContainText(texts.effects.ticked);
  await scan.button(texts.more, "Broccoli").click();
  await scan.button(texts.more, "Broccoli").click();
  await expect(line).toContainText("3 × 450 g");
  await expect.poll(() => scansOf("Broccoli")).toEqual([450, 450, 450]);
  await scan.button(texts.less, "Broccoli").click();
  await expect(line).toContainText("2 × 450 g");
  await expect.poll(() => scansOf("Broccoli")).toEqual([450, 450]);
  await scan.button(texts.takeBack, "Broccoli").click();
  await expect(line).toContainText(`${texts.takenBack}, ${texts.reopened}`);
  await expect(line).toBeFocused();
  expect(await scansOf("Broccoli")).toEqual([]);
  expect((await itemNamed(kitchen.ctx, "Broccoli")).state).toBe("needed");
});

test("earlier lines keep their buttons, and a package that was ticked before says what is there", async ({ page }) => {
  await planShopping(kitchen);
  await startList(kitchen.ctx);
  await tick(kitchen.ctx, "Broccoli", "bought", 5000);
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(codeOf(13));
  await expect(scan.line("Broccoli")).toContainText("450 g, war schon mitgezählt, im Vorrat: ");
  await scan.type(RICE);
  await expect(scan.line(RICE_NAME)).toContainText("500 g");
  await expect(scan.button(texts.takeBack, "Broccoli")).toHaveCount(0);
  await scan.button(texts.change, "Broccoli").click();
  await scan.button(texts.takeBack, "Broccoli").click();
  await isTakenBack(scan.line("Broccoli"), t);
});

test("every line has less and more in sight, and only taking all of it back is behind its name", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  for (const place of [0, 4, 13]) await scan.type(codeOf(place));
  await expect(scan.line("Broccoli")).toContainText("450 g");
  await scan.button(texts.more, RICE_NAME).click();
  await expect(scan.line(RICE_NAME)).toContainText("2 × 500 g");
  await scan.button(texts.less, RICE_NAME).click();
  await expect.poll(() => scansOf("Reis")).toEqual([500]);
  // The last one does not go with one tap too many.
  await expect(scan.button(texts.less, RICE_NAME)).toHaveAttribute("aria-disabled", "true");
  await expect(scan.button(texts.takeBack, RICE_NAME)).toHaveCount(0);
  await scan.button(texts.change, RICE_NAME).click();
  await scan.button(texts.takeBack, RICE_NAME).click();
  await isTakenBack(scan.line(RICE_NAME), t);
});

test("the camera keeps its height while the bars of the browser fold away, so that no button moves", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const scan = scanPage(page, t);
  await scan.open();
  for (const place of [0, 4]) await scan.type(codeOf(place));
  const places = async () =>
    Promise.all(
      [page.getByRole("group", { name: t.scanner.camera }), scan.button(texts.more, RICE_NAME)].map((one) =>
        one.evaluate((element) => [element.getBoundingClientRect().top + scrollY, element.getBoundingClientRect().height]),
      ),
    );
  await expect(scan.button(texts.more, RICE_NAME)).toBeVisible();
  // Its line grows with the answer.
  await expect(scan.line("Knospe Rüebli")).toContainText("1 kg");
  const before = await places();
  // The page has more room then, but it is still the same screen, with the same least height.
  const browser = await page.context().newCDPSession(page);
  await browser.send("Emulation.setSmallViewportHeightDifferenceOverride", { difference: 100 });
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => innerHeight)).toBe(800);
  expect(await places()).toEqual(before);
});

test("a name is only hyphenated where its language is known", async ({ page }) => {
  // The first is called like its food, and those have German names. The others are words of strangers or of the household.
  await addProduct(kitchen.ctx, codeOf(20), "Milchschokolade", "Milchschokolade", 100);
  await addProduct(kitchen.ctx, codeOf(21), "Kartoffelpüree", "Kartoffel", 500);
  const scan = scanPage(page, t);
  await scan.open();
  for (const place of [20, 21, 0]) await scan.type(codeOf(place));
  await expect(scan.line("Kartoffelpüree")).toContainText("500 g");
  const languageOf = (name: string) =>
    scan.line(name).getByRole("heading", { level: 3 }).evaluate((heading: HTMLElement) => [heading.lang, getComputedStyle(heading).hyphens]);
  expect(await languageOf("Milchschokolade")).toEqual(["", "auto"]);
  for (const name of ["Kartoffelpüree", RICE_NAME]) expect(await languageOf(name)).toEqual(["", "manual"]);
});

test("with large text, a long name leaves no rest of one or two letters on the line of its arrow", async ({ page }) => {
  const names = ["Milchschokolade", "Haferflocken", "Vollkornteigwaren"];
  for (const [index, name] of names.entries()) await addProduct(kitchen.ctx, codeOf(20 + index), name, name, 500);
  const scan = scanPage(page, t);
  await scan.open();
  for (const place of [20, 21, 22, 0]) await scan.type(codeOf(place));
  await expect(scan.line("Vollkornteigwaren")).toContainText("500 g");
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  const headings = page.getByRole("region", { name: texts.list }).locator("h3.hyphens-auto");
  await expect(headings).toHaveCount(3);
  for (let width = 320; width <= 480; width += 4) {
    await page.setViewportSize({ width, height: 844 });
    expect(await shortestRest(headings), `${width} pixels`).toBeGreaterThan(2);
  }
});

test("on a wide screen, the field for numbers is in sight with the first package, without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const scan = scanPage(page, t);
  await scan.open();
  for (const code of [RICE, UNKNOWN]) {
    await scan.type(code);
    await expect(scan.line(code === RICE ? RICE_NAME : texts.newProduct)).toBeVisible();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(scan.number).toBeInViewport({ ratio: 1 });
  }
});

test("on a phone, the camera begins at the very top and is dark, and the way back lies on it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  const scan = scanPage(page, t);
  await scan.open();
  const camera = page.getByRole("group", { name: t.scanner.camera });
  expect(await camera.boundingBox()).toMatchObject({ x: 0, y: 0, width: 390 });
  expect(await camera.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(19, 18, 21)");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const back = page.getByRole("main").getByRole("link", { name: t.stock.title, exact: true });
  expect((await back.boundingBox())!.y).toBeLessThan(20);
  await back.click();
  await expect(page).toHaveURL("/vorrat");
});

for (const [place, path] of [["shopping", "/einkauf"], ["stock", "/vorrat"]] as const) {
  test(`whoever comes from the page “${place}” gets back there, by the arrow and by the button`, async ({ page }) => {
    await planShopping(kitchen);
    await startList(kitchen.ctx);
    const name = t.navigation[place];
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      for (const way of [name, texts.done]) {
        await page.goto("/rezepte");
        await page.getByRole("navigation").getByRole("link", { name, exact: true }).click();
        await page.locator('main a[href^="/scannen"]').filter({ visible: true }).click();
        await expect(page.getByRole("heading", { level: 1, name: texts.title })).toBeVisible();
        // A phone loads the page again after it was away for long.
        if (width === 390) await page.reload();
        await page.getByRole("main").getByRole("link", { name: way, exact: true }).click();
        await expect(page).toHaveURL(path);
        await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
        // The next step back does not lead to the scanner once more.
        await page.goBack();
        await expect(page).toHaveURL("/rezepte");
      }
    }
  });
}

test("one button at a time is filled: the camera, and once that has been started, the way on", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const scan = scanPage(page, t);
  await scan.open();
  // Its words have the colour of the page, and what is behind them that of the words.
  const filled = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("main :is(button, a)")]
        .filter((one) => one.checkVisibility() && one.innerText.trim())
        .filter((one) => {
          const probe = one.parentElement!.appendChild(document.createElement("i"));
          probe.style.color = "var(--ink)";
          const isFilled = getComputedStyle(one).backgroundColor === getComputedStyle(probe).color;
          probe.remove();
          return isFilled;
        })
        .map((one) => one.innerText.trim()),
    );
  await scan.type(UNKNOWN);
  await expect(scan.line(texts.newProduct)).toContainText(texts.questions.unknown);
  await expect.poll(filled).toEqual([t.scanner.start]);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("", "NotAllowedError"));
  });
  await page.getByRole("button", { name: t.scanner.start }).click();
  await expect(page.getByRole("heading", { name: t.scanner.problems.refused.title })).toBeVisible();
  await expect.poll(filled).toEqual([texts.done]);
  await page.getByRole("link", { name: texts.done, exact: true }).click();
  await expect(page).toHaveURL("/vorrat");
});

test("a number that is being typed keeps its text and the focus while a package comes in", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  let answer = () => {};
  await page.route(API, async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.fallback();
  });
  await scan.type(RICE);
  await scan.number.pressSequentially("7610");
  answer();
  await expect(scan.line(RICE_NAME)).toContainText("500 g");
  await expect(scan.number).toBeFocused();
  await expect(scan.number).toHaveValue("7610");
});

test("the field for numbers stays in sight while the line above it gets longer, unless somebody has scrolled away", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(RICE);
  await scan.type(UNKNOWN);
  await expect(scan.line(texts.newProduct)).toContainText(texts.questions.unknown);
  await expect(scan.number).toBeFocused();
  expect(await isHidden(page)).toBe(false);
  await scan.type(codeOf(13));
  await expect(scan.line("Broccoli")).toContainText("450 g");
  let answer = () => {};
  await page.route(API, async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.fallback();
  });
  await scan.type(NEW_OATS);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const before = await page.evaluate(() => scrollY);
  answer();
  await expect(page.getByRole("region", { name: texts.latest })).toContainText(texts.questions.needsFood);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(before);
});

for (const { name, viewport, hasNotch } of PLACES_TO_LOOK) {
  test(`nothing that stays in sight hides what the keyboard is on, on ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    if (hasNotch) await addNotch(page);
    const scan = scanPage(page, t);
    await scan.open();
    for (const place of [0, 2, 4, 6, 8, 9, 10]) await scan.type(codeOf(place));
    await expect.poll(async () => (await db`select count(*)::int from product_scan`)[0]!.count).toBe(7);
    await goThrough(page, page.getByRole("button", { name: t.scanner.start }), page.getByRole("link", { name: "ODbL" }));
  });
}

for (const place of PLACES_WITH_A_NOTE) {
  test(`what the keyboard is on comes above a note, on ${place.name}`, async ({ page }) => {
    await lookThrough(page, place);
    await fillPantry(kitchen.ctx);
    await page.goto("/vorrat");
    await loseMilk(page);
    await page.getByRole("main").getByRole("link", { name: texts.title, exact: true }).click();
    const scan = scanPage(page, t);
    for (const number of [0, 2, 4, 6]) await scan.type(codeOf(number));
    await expect.poll(async () => (await db`select count(*)::int from product_scan`)[0]!.count).toBe(4);
    await goThrough(page, page.getByRole("button", { name: t.scanner.start }), page.getByRole("link", { name: "ODbL" }), place.enough);
  });
}

test("a new product with the right suggestion takes two taps, and is known from then on", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(NEW_OATS);
  const name = "Haferflocken";
  await expect(scan.line(name)).toContainText(texts.questions.needsFood);
  await expect(scan.sheet).toHaveCount(0);
  await scan.button(texts.assign, name).click();
  const suggestion = scan.sheet.getByRole("button", { name: new RegExp(`${texts.sheet.suggestion}$`) });
  await expect(suggestion).toHaveAttribute("aria-pressed", "true");
  await expect(scan.sheet.getByLabel(texts.sheet.weight)).toHaveValue("500");
  await scan.sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(scan.sheet).toHaveCount(0);
  await expect(scan.line(name)).toContainText("500 g");
  await scan.type(NEW_OATS);
  await expect(scan.line(name)).toHaveCount(2);
  await expect(page.getByRole("listitem").getByText(texts.questions.needsFood)).toHaveCount(0);
  await expect.poll(async () => (await db`select count(*)::int from product_scan`)[0]!.count).toBe(2);
});

test("a product becomes a food of its own, whose missing values stay missing", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(NEW_SPREAD);
  // Strangers have written the name, and it stays text.
  const name = "Kichererbsen-Aufstrich <b>Curry</b>";
  await scan.button(texts.assign, name).click();
  await scan.sheet.getByRole("button", { name: texts.sheet.ownFood }).click();
  await expect(scan.sheet.getByLabel(t.ownFood.name)).toHaveValue(name);
  await expect(scan.sheet.getByLabel(t.goals.fields.kcal)).toHaveValue("245.5");
  const fat = scan.sheet.getByLabel(t.goals.fields.fat);
  await expect(fat).toHaveValue("");
  await scan.sheet.getByLabel(t.ownFood.section).selectOption("vorrat");
  await scan.sheet.getByLabel(t.ownFood.produce.label).selectOption("no");
  await scan.sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(fat).toHaveAccessibleDescription("Eine Zahl von 0 bis 100.");
  await expect(fat).toBeFocused();
  expect((await db`select count(*)::int from product where code = ${NEW_SPREAD}`)[0]!.count).toBe(0);
  await fat.fill("14,2");
  await scan.sheet.getByRole("button", { name: t.actions.save }).click();
  // The household tracks new foods by their amount, and nobody has said how much is in it.
  await expect(scan.sheet.getByText("Darum braucht es das Gewicht")).toBeVisible();
  await scan.sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(scan.sheet.getByLabel(texts.sheet.weight)).toHaveAccessibleDescription(new RegExp("^Eine Zahl über 0"));
  await scan.sheet.getByLabel(texts.sheet.weight).fill("180");
  await scan.sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(scan.sheet).toHaveCount(0);
  await expect(scan.line(name)).toContainText("180 g");
  const [food] = await db`select * from food where name = ${name}`;
  expect(food).toMatchObject({ household_id: kitchen.ctx.householdId, section: "vorrat", is_produce: false });
});

test("four zeros are asked about once", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(UNKNOWN);
  await expect(scan.line(texts.newProduct)).toContainText(texts.questions.unknown);
  await scan.button(texts.assign, texts.newProduct).click();
  await scan.sheet.getByRole("button", { name: texts.sheet.ownFood }).click();
  await scan.sheet.getByLabel(t.ownFood.name).fill("Mineralwasser");
  for (const nutrient of ["kcal", "protein", "fat", "carbs"] as const) await scan.sheet.getByLabel(t.goals.fields[nutrient]).fill("0");
  await scan.sheet.getByLabel(texts.sheet.weight).fill("1,5 kg");
  const save = scan.sheet.getByRole("button", { name: t.actions.save });
  await save.click();
  await expect(scan.sheet.getByRole("alert")).toHaveText(texts.sheet.zeroNutrients);
  // Also if the confirmed answer does not get through.
  await page.route(`${API}/*`, (route) => route.abort(), { times: 1 });
  await save.click();
  await expect(scan.sheet.getByRole("alert")).toHaveText(texts.sheet.lost);
  await save.click();
  await expect(scan.sheet).toHaveCount(0);
  await expect(scan.line("Mineralwasser")).toContainText("1.5 kg");
});

test("a food of one's own is still there after a look at the others", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(UNKNOWN);
  await scan.button(texts.assign, texts.newProduct).click();
  const own = scan.sheet.getByRole("button", { name: texts.sheet.ownFood });
  await own.click();
  await scan.sheet.getByLabel(t.ownFood.name).fill("Mineralwasser");
  await scan.sheet.getByLabel(t.goals.fields.fat).fill("0,1");
  await scan.sheet.getByRole("button", { name: texts.sheet.existing }).click();
  await expect(scan.sheet.getByRole("searchbox")).toBeVisible();
  await own.click();
  await expect(scan.sheet.getByLabel(t.ownFood.name)).toHaveValue("Mineralwasser");
  await expect(scan.sheet.getByLabel(t.goals.fields.fat)).toHaveValue("0,1");
});

test("a lost answer stays with its line, and trying again books once", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await page.route(API, loseAnswer, { times: 1 });
  await scan.type(RICE);
  await expect(scan.line(RICE)).toContainText(texts.failures.lost);
  await scan.type(codeOf(1));
  await expect(scan.line(PACKAGES[1][0])).toContainText("500 g");
  expect(await scansOf("Reis")).toEqual([500]);
  await scan.button(t.plan.tryAgain, RICE).click();
  await expect(scan.line(RICE_NAME)).toContainText("500 g");
  expect(await scansOf("Reis")).toEqual([500]);

  // Left out, it is taken back, as it is booked without anybody knowing.
  await page.route(API, loseAnswer, { times: 1 });
  await scan.type(RICE);
  await scan.button(texts.leaveOut, RICE).click();
  await expect(scan.line(RICE)).toHaveCount(0);
  await isTakenBack(scan.line(RICE_NAME).first(), t);
  expect(await scansOf("Reis")).toEqual([500]);
});

test("a package that was left out is not booked by its first request, which arrives after all", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  let late: { data: string; headers: Record<string, string> };
  await page.route(API, async (route) => {
    late = { data: route.request().postData()!, headers: await route.request().allHeaders() };
    await route.abort();
  }, { times: 1 });
  await scan.type(RICE);
  await scan.button(texts.leaveOut, RICE).click();
  await isTakenBack(scan.line(RICE_NAME), t);
  const answer = await page.evaluate(
    async ({ data, headers }) => (await fetch("/api/scan", { method: "POST", body: data, headers })).status,
    { data: late!.data, headers: Object.fromEntries(Object.entries(late!.headers).filter(([name]) => /^(x-|content-type)/.test(name))) },
  );
  expect(answer).toBe(200);
  expect(await scansOf("Reis")).toEqual([]);
});

test("two packages of the same new product are explained once", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(NEW_OATS);
  await scan.type(NEW_OATS);
  const name = "Haferflocken";
  await expect(scan.button(texts.assign, name)).toHaveCount(2);
  await scan.button(texts.assign, name).first().click();
  await scan.sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(scan.line(name).filter({ hasText: "500 g" })).toHaveCount(2);
  await expect(scan.button(texts.assign, name)).toHaveCount(0);
  await expect.poll(async () => (await db`select count(*)::int from product_scan`)[0]!.count).toBe(2);
});

test("a package that is on its way back says so", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(RICE);
  let answer = () => {};
  await page.route(`${API}/*`, async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.continue();
  }, { times: 1 });
  await scan.button(texts.takeBack, RICE_NAME).click();
  const line = scan.line(RICE_NAME);
  await expect(line).toContainText(`${texts.takingBack} …`);
  await expect(line.getByRole("button")).toHaveCount(0);
  await expect(line).not.toContainText("500 g");
  answer();
  await isTakenBack(line, t);
});

test("a link whose answer is lost can be saved again, and counts once", async ({ page }) => {
  await updateFoodPrefs(kitchen.ctx, await foodNamed("Reis"), {});
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(UNKNOWN);
  await scan.button(texts.assign, texts.newProduct).click();
  await scan.sheet.getByRole("searchbox").fill("Reis");
  await scan.sheet.getByRole("button", { name: /^Reis Reis poliert/ }).click();
  await scan.sheet.getByLabel(texts.sheet.weight).fill("750");
  await page.route(`${API}/*`, loseAnswer, { times: 1 });
  const save = scan.sheet.getByRole("button", { name: t.actions.save });
  await save.click();
  await expect(scan.sheet.getByRole("alert")).toHaveText(texts.sheet.lost);
  await save.click();
  await expect(scan.sheet).toHaveCount(0);
  await expect(scan.line("Reis")).toContainText("750 g");
  expect(await scansOf("Reis")).toEqual([750]);
});

test("a label of the shop, a service in trouble and a missing weight each say what to do", async ({ page }) => {
  await addProduct(kitchen.ctx, UNKNOWN, "Quinoa bunt", "Reis", null);
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(NOT_REACHED);
  await expect(scan.line(texts.newProduct)).toContainText(texts.questions.service);
  // It would get the same answer for a while.
  await expect(scan.button(texts.askAgain, texts.newProduct)).toHaveCount(0);
  await expect(scan.button(texts.assign, texts.newProduct)).toBeVisible();

  await scan.type(UNKNOWN);
  await scan.button(texts.addWeight, "Quinoa bunt").click();
  await scan.sheet.getByLabel(texts.sheet.weight).fill("400");
  await page.keyboard.press("Enter");
  await expect(scan.line("Quinoa bunt")).toContainText("400 g");
  await expect(scan.button(texts.askAgain, texts.newProduct)).toBeVisible({ timeout: 12_000 });

  await scan.type(SHOP_LABEL);
  await expect(scan.line(t.scanner.shopLabel)).toContainText("Das ist eine Etikette aus dem Laden. Trag die Menge im Vorrat ein.");
  await page.getByRole("link", { name: texts.findInStock }).click();
  await expect(page).toHaveURL(/\/vorrat/);
  await expect(page.getByRole("searchbox")).toBeFocused();
  // What is still open is not forgotten there.
  await page.getByRole("status").getByRole("link", { name: texts.toScans }).click();
  await expect(scan.line(texts.newProduct)).toBeVisible();
});

test("a limit for hours waits for nobody, and a short one asks again by itself once", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  let asked = 0;
  let retryAfterSec = 50_400;
  await page.route(API, (route) => {
    asked++;
    return route.fulfill({ json: { result: "not_reached", code: UNKNOWN, reason: "limit", retryAfterSec } });
  });
  await scan.type(UNKNOWN);
  await expect(scan.line(texts.newProduct)).toContainText(texts.questions.limitLong);
  await expect(scan.button(texts.assign, texts.newProduct)).toBeVisible();
  retryAfterSec = 2;
  await scan.type(UNKNOWN);
  const main = page.getByRole("region");
  await expect(main.getByText(texts.questions.limitShort)).toBeVisible();
  await expect(main.getByText(texts.questions.limitLong)).toHaveCount(2);
  await page.waitForTimeout(3_000);
  expect(asked).toBe(3);
});

test("whoever leaves while something is sent loses nothing", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  let answer = () => {};
  await page.route(API, async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.continue();
  }, { times: 1 });
  await scan.type(RICE);
  await scan.type(codeOf(1));
  await expect(page.getByText(texts.waiting)).toHaveCount(2);

  // Closing the page asks first.
  const question = page.waitForEvent("dialog");
  const leaving = page.goto("/vorrat").catch(() => {});
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await leaving;

  // Another page of the app needs no question, as the scans go on.
  await page.getByRole("link", { name: t.navigation.recipes }).click();
  await expect(page.getByRole("heading", { level: 1, name: t.recipes.title })).toBeVisible();
  answer();
  await expect.poll(() => scansOf("Teigwaren")).toEqual([500]);
  expect(await scansOf("Reis")).toEqual([500]);
  await page.goBack();
  await expect(scan.line(RICE_NAME)).toContainText("500 g");
});

test("whoever is not signed in any more is still asked before open scans are lost", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(UNKNOWN);
  await expect(scan.line(texts.newProduct)).toBeVisible();
  // As if the session had ended by itself.
  await page.context().clearCookies();
  await page.getByRole("link", { name: t.navigation.recipes }).click();
  await expect(page).toHaveURL(/\/login/);
  const question = page.waitForEvent("dialog", { timeout: 10_000 });
  void page.close({ runBeforeUnload: true });
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();

  // And they are there for whoever comes back.
  await page.getByLabel(t.fields.email).fill(admin.email);
  await page.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: t.login.submit }).click();
  await page.getByRole("status").getByRole("link", { name: texts.toScans }).click();
  await expect(scan.line(texts.newProduct)).toBeVisible();
});

test("two people scan at the same time, and whoever is first says what a product is", async ({ page, browser }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await scan.type(UNKNOWN);
  await scan.button(texts.assign, texts.newProduct).click();

  const context = await browser.newContext({ locale: "de-DE" });
  const other = await context.newPage();
  await signIn({ page: other, t }, member);
  await expect(other).toHaveURL("/");
  const second = scanPage(other, t);
  await second.open();
  await second.type(UNKNOWN);
  await second.button(texts.assign, texts.newProduct).click();
  await second.sheet.getByRole("searchbox").fill("Zucker");
  await second.sheet.getByRole("button", { name: /^Zucker Zucker, weiss/ }).click();
  await second.sheet.getByLabel(texts.sheet.productName).fill("Rohrzucker");
  await second.sheet.getByLabel(texts.sheet.weight).fill("800");
  await second.sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(second.line("Rohrzucker")).toContainText("800 g");

  await scan.sheet.getByRole("searchbox").fill("Reis");
  await scan.sheet.getByRole("button", { name: /^Reis Reis poliert/ }).click();
  await scan.sheet.getByLabel(texts.sheet.weight).fill("500");
  await scan.sheet.getByRole("button", { name: t.actions.save }).click();
  // What counts is what the first one has said.
  await expect(scan.line("Rohrzucker")).toContainText("800 g, im Vorrat: ca. 1.6 kg");
  expect(await scansOf("Zucker")).toEqual([800, 800]);
  expect(await scansOf("Reis")).toEqual([]);
  await context.close();
});

test("somebody else who signs in meanwhile does not get the scans", async ({ page, context }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await context.clearCookies();
  await scan.type(RICE);
  await expect(scan.line(RICE)).toContainText(texts.failures.signedOut);
  const other = await context.newPage();
  await signIn({ page: other, t }, member);
  await expect(other).toHaveURL("/");
  await scan.button(t.plan.tryAgain, RICE).click();
  await expect(scan.line(RICE)).toContainText(texts.failures.otherPerson);
  expect(await scansOf("Reis")).toEqual([]);
  await context.clearCookies();
  await signIn({ page: other, t });
  await expect(other).toHaveURL("/");
  await scan.button(t.plan.tryAgain, RICE).click();
  await expect(scan.line(RICE_NAME)).toContainText("500 g");
  expect(await scansOf("Reis")).toEqual([500]);
});

test("a scan that failed under somebody else is sent once the right person is back", async ({ page, context }) => {
  const scan = scanPage(page, t);
  await scan.open();
  const beside = await context.newPage();
  await signIn({ page: beside, t }, member);
  await expect(beside).toHaveURL("/");
  await scan.type(RICE);
  await expect(scan.line(RICE)).toContainText(texts.failures.otherPerson);
  // Whoever that was has signed out again.
  await context.clearCookies();
  await page.getByRole("link", { name: t.navigation.recipes }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await scansOf("Reis")).toEqual([]);
  await page.getByLabel(t.fields.email).fill(admin.email);
  await page.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: t.login.submit }).click();
  await expect.poll(() => scansOf("Reis")).toEqual([500]);
});

test("everything works with the keyboard and is read out", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  await scan.number.focus();
  await page.keyboard.type(RICE);
  await page.keyboard.press("Enter");
  await expect(scan.line(RICE_NAME)).toContainText("500 g");
  await expect.poll(() => results(page)).toEqual([`${RICE_NAME}, 500 g, im Vorrat: ca. 500 g`]);
  // The status says the new number, so the one between the buttons must not say it as well.
  await expect(scan.line(RICE_NAME).locator("[aria-live]")).toHaveCount(0);
  await scan.button(texts.more, RICE_NAME).focus();
  await page.keyboard.press("Enter");
  await expect(scan.button(texts.more, RICE_NAME)).toBeFocused();
  await expect.poll(async () => (await spoken(page)).at(-1)).toBe(`${RICE_NAME}, 2 × 500 g, im Vorrat: ca. 1 kg`);
  await scan.button(texts.takeBack, RICE_NAME).focus();
  await page.keyboard.press("Enter");
  await expect(scan.line(RICE_NAME)).toBeFocused();
  await expect.poll(async () => (await spoken(page)).at(-1)).toBe(`${RICE_NAME}, ${texts.takenBack}`);

  await scan.type(UNKNOWN);
  await expect.poll(async () => (await spoken(page)).at(-1)).toBe(`${texts.newProduct}. ${texts.questions.unknown}`);
  const assign = scan.button(texts.assign, texts.newProduct);
  await assign.focus();
  await page.keyboard.press("Enter");
  await expect(scan.sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(scan.sheet).toHaveCount(0);
  await expect(assign).toBeFocused();
});

test("screen readers hear once what came of a scan, and only if that takes long, first that it has counted", async ({ page }) => {
  const scan = scanPage(page, t);
  await scan.open();
  let waitMs = 0;
  await page.route(API, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    await route.fulfill({ json: { result: "unknown", code: UNKNOWN } });
  });
  const result = `${texts.newProduct}. ${texts.questions.unknown}`;
  await scan.type(UNKNOWN);
  await expect.poll(() => spoken(page)).toEqual([result]);
  await page.waitForTimeout(1_500);
  expect(await spoken(page)).toEqual([result]);
  waitMs = 2_500;
  await scan.type(UNKNOWN);
  await expect.poll(() => spoken(page)).toEqual([result, t.scanner.counted]);
  await expect.poll(() => spoken(page)).toEqual([result, t.scanner.counted, result]);
});

test("stock and list lead to the scanner, above all when everything is ticked", async ({ page }) => {
  await planShopping(kitchen);
  await startList(kitchen.ctx);
  const heading = page.getByRole("heading", { level: 1, name: texts.title });
  await page.goto("/vorrat");
  await page.getByRole("link", { name: texts.title, exact: true }).click();
  await expect(heading).toBeVisible();
  await page.goto("/einkauf");
  await page.getByRole("link", { name: texts.title, exact: true }).click();
  await expect(heading).toBeVisible();
  await tickAll(kitchen.ctx);
  await page.goto("/einkauf");
  await page.getByRole("main").getByText(t.shopping.done.scan).locator("..").getByRole("link", { name: texts.title }).click();
  await expect(heading).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("listitem")).toHaveCount(4);
});

test("a product can be corrected, and a change by somebody else is not lost silently", async ({ page }) => {
  await page.goto("/einstellungen");
  await expect(page.getByText("Produktdaten von Open Food Facts (openfoodfacts.org), Lizenz ODbL")).toBeVisible();
  await page.getByRole("link", { name: t.products.title }).click();
  await page.getByRole("searchbox").fill("reis");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: new RegExp(`^${RICE_NAME}`) }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel(texts.sheet.weight).fill("0");
  await sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(sheet.getByLabel(texts.sheet.weight)).toBeFocused();
  await sheet.getByLabel(texts.sheet.weight).fill("1 kg");
  await db`update product set name = 'Basmati Beutel', version = version + 1 where code = ${RICE}`;
  await sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(sheet.getByRole("alert")).toContainText("Jetzt gilt: Basmati Beutel, Reis, 500 g.");
  await sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(`^${RICE_NAME}.*1 kg`, "s") })).toBeVisible();
  expect((await db`select name, package_grams, version from product where code = ${RICE}`)[0]).toEqual({ name: RICE_NAME, package_grams: 1000, version: 3 });
});
