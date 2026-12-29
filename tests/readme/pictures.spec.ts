import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, type BrowserContextOptions, expect, type Page, test } from "@playwright/test";
import sharp from "sharp";
import { addDays, mondayOf } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { signIn } from "../e2e/household";
import { startWeek, WEEK_URL } from "../e2e/pretended-week";
import { createKitchen } from "../e2e/recipes";
import { planWeek, shop } from "./household";

// Takes the pictures of the README and the guide, and writes them to docs/images: npm run pictures
// It is always the same Thursday, so that a picture only changes when the app does.

const TODAY = "2027-01-14";
const NOW = `${TODAY}T17:20:00+01:00`;
const FOLDER = "docs/images";
const t = messages.en;
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const WIDE = { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1.5, isMobile: false, hasTouch: false };

test.describe.configure({ timeout: 60_000 });
test.use({ actionTimeout: 10_000 });

let world: Awaited<ReturnType<typeof startWeek>>;
let planned: Awaited<ReturnType<typeof planWeek>>;

test.beforeAll(async () => {
  world = await startWeek({});
  await world.setTime(NOW, []);
  // The functions of the app that fill the database run in this process, which needs the same clock. From here on.
  process.env.PRETENDED_CLOCK = join(process.env.DATA_DIR!, "clock");
  await writeFile(process.env.PRETENDED_CLOCK, String(Date.parse(NOW) - Date.now()));
  await import("../e2e/pretend-clock.mjs");

  const kitchen = await createKitchen();
  const monday = mondayOf(TODAY);
  planned = await planWeek(kitchen, monday);
  await shop(kitchen, addDays(monday, 6), new Date());
  await mkdir(FOLDER, { recursive: true });
});
test.afterAll(() => world?.stop());

/** Anna's browser, signed in and with the week open. */
async function open(browser: Browser, options: BrowserContextOptions): Promise<Page> {
  const context = await browser.newContext({ baseURL: WEEK_URL, locale: "en-GB", reducedMotion: "reduce", ...options });
  await context.clock.setSystemTime(NOW);
  const page = await context.newPage();
  await signIn({ page, t });
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  return page;
}

/** Saves what is on the screen, with round corners and a thin edge, as the page behind it can have the same colour. */
async function take(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  // Away from what the last click has left it on, which would look chosen.
  await page.mouse.move(0, 0);
  const picture = sharp(await page.screenshot({ animations: "disabled" }));
  const { width, height } = await picture.metadata();
  const frame = (look: string) => Buffer.from(`<svg width="${width}" height="${height}"><rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="28" ${look}/></svg>`);
  await picture
    .composite([{ input: frame(`fill="#fff"`), blend: "dest-in" }, { input: frame(`fill="none" stroke="#8a94a6" stroke-width="2"`) }])
    .webp({ quality: 80, effort: 6 })
    .toFile(join(FOLDER, `${name}.webp`));
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`the week on a wide screen, ${colorScheme}`, async ({ browser }) => {
    const page = await open(browser, { ...WIDE, colorScheme });
    await take(page, `week-wide-${colorScheme}`);
    await page.context().close();
  });
}

test("the screens on a phone", async ({ browser }) => {
  const page = await open(browser, { ...PHONE, colorScheme: "light" });
  await take(page, "week");

  await page.getByRole("button", { name: /Alpine macaroni/ }).first().click();
  await expect(page.getByRole("dialog").getByRole("checkbox", { name: "Anna" })).toBeChecked();
  await take(page, "portions");

  await page.goto(`/rezepte/${planned.recipe}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await take(page, "recipe");

  await page.goto(`/plan/${planned.dinner}/kochen?schritt=4`);
  await expect(page.getByRole("heading", { name: fill(t.cooking.step, { number: 4, count: 5 }) })).toBeAttached();
  await take(page, "cooking");

  await page.goto("/einkauf");
  await expect(page.getByRole("checkbox", { name: /^Carrot/ })).toBeVisible();
  await take(page, "shopping");

  await page.goto("/vorrat");
  await expect(page.getByRole("heading", { level: 1, name: t.stock.title })).toBeVisible();
  await take(page, "stock");
  await page.context().close();
});
