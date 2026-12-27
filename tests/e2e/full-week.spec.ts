import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, type Browser, expect, type Page, type Request } from "@playwright/test";
import { addDays } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { admin, member, SETUP_TOKEN } from "./app";
import { lookAtIt } from "./lentil-dal";
import { totpCode } from "./authenticator";
import { writeFilm } from "./camera-film";
import { emptyDatabase } from "./db";
import { signIn } from "./household";
import { startWeek, WEEK_URL } from "./pretended-week";
import { addFoods } from "./recipes";
import { NEW_OATS, scanPage, UNKNOWN as RICE } from "./scan-page";
import { details, line, sheet } from "./shopping-page";
import { openDay } from "./week-page";

// One household lives through a whole week, from the empty installation to the list for the week after. The days
// pass on a pretended clock, always the same ones: Sunday 28 February 2027 to Sunday 7 March.
//
// THE RECIPES, each for 4 servings. Values per 100 g from data/foods.json: kcal / protein / fat / carbohydrates.
//
//   Reispfanne   300 g rice      352 /  7.4 / 0.9 / 78     1056   kcal   22.2 g    2.7 g   234   g
//                600 g chicken   107 / 24.6 / 1   /  0      642         147.6      6          0
//                400 g carrots    42 /  0.6 / 0.4 /  7.6    168           2.4      1.6       30.4
//                2 EL oil        900 /  0   / 100 /  0      248.4         0       27.6        0      (30 ml of 0.92 g)
//                                                          2114.4       172.2     37.9      264.4
//   Pasta        400 g pasta     353 / 12.6 / 1.2 / 70.5   1412          50.4      4.8      282
//                2 tins          22 /  1.1 / 0.1 /  3.8     176           8.8      0.8       30.4    (400 g each)
//                2 EL oil                                   248.4         0       27.6        0
//                                                          1836.4        59.2     33.2      312.4
//
// THE PORTIONS. Two people at the table eat two servings, divided by their goals: 1842 and 2763 kcal are 2 to 3, so
// Anna gets 0.8 servings and Beat 1.2.
//
//   Monday, all 4 servings cooked: Anna 20 %, Beat 30 %, and half of it is left over
//     Anna   2114.4 × 0.2 = 422.9 kcal, 172.2 × 0.2 = 34.4 g protein
//     Beat   2114.4 × 0.3 = 634.3 kcal, 51.7 g protein, 11.4 g fat, 79.3 g carbohydrates
//   Tuesday, only Beat: 100 g oats = 381 kcal
//   Wednesday, 2 servings cooked, half the recipe: 918.2 kcal
//     Anna   918.2 × 0.4 = 367.3 kcal      Beat   918.2 × 0.6 = 550.9 kcal
//
// THE STOCK, in grams. Carrots are bought in pieces of 80 g, and chicken in pieces of 150 g.
//
//             before   Mo   Tu   We   to buy                  at home then       after Mo   after Tu
//   rice         120   300             180                     120 + 2 × 500       820
//   chicken        0   600             600 = 4 pieces          650 (corrected)      50
//   carrots      100   400             300 = 3.75, so 4: 320   420                  20
//   oats           0        100        100                     2 × 500            1000        900
//   pasta        500             200     0                     500                 500        500   (We was skipped)
//   tins         800             400     0                     800                 800        800
//
// TWO MORE SERVINGS on Monday, after the shop, are half of the recipe more. At home are by then 120 + 180 = 300 g of
// rice, 650 g of chicken and 100 + 320 = 420 g of carrots.
//
//   rice         450 − 300 = 150
//   chicken      900 − 650 = 250 = 1.67 pieces, so 2: 300 g
//   carrots      600 − 420 = 180 = 2.25 pieces, so 3: 240 g
//
// THE NEXT WEEK is the same again. Missing are only chicken, 600 − 50 = 550 = 3.7 pieces, so 4: 600 g, and carrots,
// 400 − 20 = 380 = 4.75 pieces, so 5: 400 g.

const t = messages["de-CH"];
const STIR_FRY = "Reispfanne mit Poulet";
const PASTA = "Pasta mit Tomaten";
const OIL = "2 EL Öl";
const pages = {
  "/reispfanne": {
    name: STIR_FRY, recipeYield: "4 Portionen",
    recipeIngredient: ["300 g Reis", "600 g Pouletbrust", "400 g Karotten", OIL],
    recipeInstructions: ["Den Reis kochen.", "Poulet und Karotten anbraten und mit dem Reis mischen."],
  },
  "/pasta": {
    name: PASTA, recipeYield: "4 Portionen",
    recipeIngredient: ["400 g Teigwaren", "2 Dosen Pelati", OIL, "Salz", "Pfeffer"],
    recipeInstructions: ["Alles kochen."],
  },
};
/** What Beat ticks in the shop, the latest first. From three on, pieces are told whole: 650 g are 4.3 of them. */
const TICKED = ["Pfeffer", "Reis: 180 g", "Haferflocken: 100 g", "Karotte: 4 Stück (320 g)", "Pouletbrust: 4 Stück (650 g)"];
const goals = { anna: { kcal: 1842, protein: 110 }, beat: { kcal: 2763, protein: 151, fat: 97, carbs: 339 } };

type Week = Awaited<ReturnType<typeof startWeek>>;

/** A browser whose camera sees a package of rice and then one of oats, and nothing for longer than anybody needs. */
const test = base.extend<{ week: Week }, { film: string }>({
  // The smaller browser that Playwright takes otherwise has no camera at all.
  channel: ["chromium", { scope: "worker" }],
  film: [
    async ({}, use) => {
      const folder = await mkdtemp(join(tmpdir(), "tellerwoche-film-"));
      const film = join(folder, "packages.mjpeg");
      await writeFilm(film, [{ seconds: 3, code: RICE }, { seconds: 2.5 }, { seconds: 3, code: NEW_OATS }, { seconds: 20 }]);
      await use(film);
      await rm(folder, { recursive: true });
    },
    { scope: "worker" },
  ],
  launchOptions: [
    async ({ film }, use) => use({ args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${film}`] }),
    { scope: "worker" },
  ],
  baseURL: WEEK_URL,
  week: async ({ browser }, use) => {
    await emptyDatabase();
    await addFoods();
    const week = await startWeek(pages);
    await use(week);
    // The app does not stop as long as a phone keeps a connection open.
    await Promise.all(browser.contexts().map((phone) => phone.close()));
    await week.stop();
  },
});
test.describe.configure({ timeout: 180_000 });
test.use({ actionTimeout: 15_000 });

/** Until something from the other phone is here. */
const SOON = { timeout: 15_000 };

/** A phone of somebody, with everything that goes wrong on it and everything it is sent. */
async function phoneOf(browser: Browser, locale: string, time: string) {
  const context = await browser.newContext({ locale });
  await context.clock.install({ time });
  const page = await context.newPage();
  const problems: string[] = [];
  const received: Promise<(number | string)[]>[] = [];
  /** How many pages the server had sent when something was asked for. */
  const askedBy = new Map<Request, number>();
  let sent = 0;
  const underWay = new Set<Request>();
  page.on("request", (request) => underWay.add(request));
  page.on("requestfinished", (request) => underWay.delete(request));
  page.on("requestfailed", (request) => underWay.delete(request));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  page.on("pageerror", ({ message }) => problems.push(message));
  page.on("request", (request) => askedBy.set(request, sent));
  page.on("response", (response) => {
    const request = response.request();
    if (request.isNavigationRequest()) askedBy.set(request, ++sent);
    // The scanner is no text, and the same for everybody.
    if (!["document", "fetch"].includes(request.resourceType()) || response.url().endsWith(".wasm")) return;
    // Once another page has come, the browser throws away what the one before had asked for. And a page itself gives
    // up what it does not need any more, such as suggestions as soon as a dish is chosen.
    const isUnwanted = () => sent > askedBy.get(request)! || request.failure()?.errorText === "net::ERR_ABORTED";
    received.push(response.text().then(goalsIn, () => (isUnwanted() ? [] : [`cannot be read: ${response.url()}`])));
  });
  /** Goals of Beat that the server has sent to this phone, and answers of which nobody can say. */
  return { context, page, problems, underWay, goalsReceived: async () => [...new Set((await Promise.all(received)).flat())] };
}

/** Which goals of Beat are in a text, as data or as people read them. IDs and the numbers of rows can be the same by chance. */
const goalsIn = (text: string) =>
  Object.values(goals.beat).filter((goal) => new RegExp(`(?<![\\w$-])${goal}(?![\\w:-])`).test(text.replaceAll(/(\d)[’,](?=\d{3})/g, "$1")));

const day = (page: Page, name: string) => page.locator("[data-week]").getByRole("region", { name });
const meal = (page: Page, on: string, title: string) => day(page, on).getByRole("button", { name: new RegExp(title) });
/** In whichever week is there. */
const open = async (page: Page, name: string) => {
  const weekday = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag"].indexOf(name);
  if (weekday < 0) throw new Error(`No day of this week is called ${name}`);
  await openDay(page, addDays("2027-03-01", weekday));
};
const person = (page: Page, name: string) => sheet(page).getByRole("checkbox", { name });
const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).click();
const inSheet = (page: Page, name: string | RegExp) => sheet(page).getByRole("button", { name, exact: typeof name === "string" });
const row = (page: Page, food: string) => page.locator("main li").filter({ has: page.getByText(food, { exact: true }) });

async function go(page: Page, place: "week" | "shopping" | "recipes" | "stock") {
  await page.getByRole("navigation", { name: t.navigation.label }).getByRole("link", { name: t.navigation[place], exact: true }).click();
  const title = { week: t.week.current, shopping: t.shopping.title, recipes: t.recipes.title, stock: t.stock.title }[place];
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

async function nextWeek(page: Page) {
  await page.getByRole("link", { name: t.week.forward }).click();
  await expect(page.getByRole("heading", { level: 1, name: t.week.next })).toBeVisible();
}

const planOn = (page: Page, name: string) => press(page, fill(t.week.add, { day: name }));
async function submitPlan(page: Page) {
  await inSheet(page, t.plan.submit).click();
  await expect(sheet(page)).toHaveCount(0);
}

/** A text that starts with a number, but not in the middle of another one: "50 g" is not in "650 g". */
const whole = (text: string) => new RegExp(`(?<![\\d.,’])${text.replaceAll(/[.()]/g, "\\$&").replaceAll(" ", "\\s")}`);

/** What is there of these foods, on the page of the stock. */
async function expectStock(page: Page, amounts: Record<string, string>) {
  await go(page, "stock");
  for (const [food, amount] of Object.entries(amounts)) await expect(row(page, food), food).toContainText(whole(amount));
}

/** Says how much of a food is there, whether or not the household has it already. */
async function enterStock(page: Page, food: string, grams: string) {
  await page.getByRole("searchbox").fill(food);
  await row(page, food).getByRole("button").first().click();
  await sheet(page).getByLabel(t.stock.amount).fill(grams);
  await inSheet(page, t.actions.save).click();
  await expect(sheet(page)).toHaveCount(0);
}

/** The food and the amount of every line of the list that is still to buy, or not any more, from top to bottom. */
const linesOf = (page: Page, which: "open" | "ticked") =>
  page.getByRole("main").getByRole("checkbox", { checked: which === "ticked" }).evaluateAll((lines, extra) =>
    lines.map((one) => {
      // Below the food, it can say that this comes on top of what is ticked.
      const food = one.querySelector(".hyphens-auto")!.textContent + (one.textContent!.includes(extra) ? ` ${extra}` : "");
      return [food, one.nextElementSibling!.textContent!.replaceAll("\u00a0", " ")].filter(Boolean).join(": ");
    }), t.shopping.extra,
  );

test("a household lives through a whole week", async ({ browser, week }) => {
  const sunday = "2027-02-28T10:00:00+01:00";
  // Her phone speaks English until she says otherwise.
  const annas = await phoneOf(browser, "en-GB", sunday);
  const beats = await phoneOf(browser, "de-CH", sunday);
  const [anna, beat] = [annas.page, beats.page];
  /** Waits for what is under way: a session could otherwise be good at the start of a request and too old at its end. */
  const timeIs = async (time: string) => {
    await expect.poll(() => annas.underWay.size + beats.underWay.size, SOON).toBe(0);
    await week.setTime(time, [annas.context, beats.context]);
  };
  /** After each part, nothing may have gone wrong unseen, on the phones or in the server. */
  const part = (title: string, happens: () => Promise<void>) =>
    test.step(title, async () => {
      await happens();
      expect(annas.problems, "the console of Anna's browser").toEqual([]);
      expect(beats.problems, "the console of Beat's browser").toEqual([]);
      expect(await week.log(), "the log of the server").toBe("");
      expect(await annas.goalsReceived(), "goals of Beat on Anna's phone").toEqual([]);
    });
  await timeIs(sunday);

  await part("Anna sets up the installation, her second factor, her goals and her language", async () => {
    const en = messages.en;
    await anna.goto("/setup");
    await anna.getByLabel(en.fields.setupToken, { exact: true }).fill(SETUP_TOKEN);
    await anna.getByLabel(en.fields.householdName).fill("Zuhause");
    await anna.getByLabel(en.fields.name, { exact: true }).fill(admin.name);
    await anna.getByLabel(en.fields.email).fill(admin.email);
    await anna.getByLabel(en.fields.password, { exact: true }).fill(admin.password);
    await press(anna, en.setup.submit);
    await expect(anna.getByRole("status")).toHaveText(en.login.done.setup);
    await signIn({ page: anna, t: en });
    await anna.getByRole("radio", { name: en.welcome.yes }).check();
    await press(anna, en.welcome.submit);
    await expect(anna).toHaveURL("/");

    await anna.goto("/einstellungen/zwei-faktor");
    await press(anna, en.twoFactor.start);
    const secret = await anna.getByRole("definition").innerText();
    await anna.getByRole("textbox", { name: en.fields.code }).fill(totpCode(secret, Date.parse(sunday)));
    await press(anna, en.twoFactor.confirm);
    await press(anna, en.twoFactor.codesDone);

    await anna.goto("/einstellungen/ziele");
    await anna.getByLabel(en.goals.fields.kcal).fill(String(goals.anna.kcal));
    await anna.getByLabel(en.goals.fields.protein).fill(String(goals.anna.protein));
    await press(anna, en.actions.save);
    await expect(anna.getByText(en.success.saved)).toBeVisible();

    await anna.goto("/einstellungen/profil");
    await anna.getByRole("radio", { name: "Deutsch" }).check();
    await press(anna, en.actions.save);
    await expect(anna.locator("html")).toHaveAttribute("lang", "de-CH");

    // From now on, her password alone is not enough. A code works only once, so she needs the next one.
    await timeIs("2027-02-28T10:10:00+01:00");
    await anna.goto("/einstellungen");
    await press(anna, t.actions.signOut);
    await expect(anna).toHaveURL("/login");
    await signIn({ page: anna, t });
    await anna.getByLabel(t.fields.code).fill(totpCode(secret, Date.parse("2027-02-28T10:10:00+01:00")));
    await press(anna, t.login.codeSubmit);
    await expect(anna.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  });

  await part("Beat joins on his own phone, and keeps his goals to himself", async () => {
    await anna.goto("/einstellungen/personen");
    await press(anna, t.people.inviteSubmit);
    const link = await anna.getByLabel(t.link.label, { exact: true }).inputValue();
    await beat.goto(link);
    await beat.getByLabel(t.fields.name).fill(member.name);
    await beat.getByLabel(t.fields.email).fill(member.email);
    await beat.getByLabel(t.fields.password, { exact: true }).fill(member.password);
    await press(beat, t.invitation.submit);
    await expect(beat.getByRole("status")).toHaveText(t.login.done.invitation);
    await signIn({ page: beat, t }, member);
    await beat.getByRole("radio", { name: t.welcome.no }).check();
    await press(beat, t.welcome.submit);
    await expect(beat).toHaveURL("/");
    await beat.goto("/einstellungen/ziele");
    for (const [name, goal] of Object.entries(goals.beat)) await beat.getByLabel(t.goals.fields[name as keyof typeof goals.beat]).fill(String(goal));
    await press(beat, t.actions.save);
    await expect(beat.getByText(t.success.saved)).toBeVisible();
    await expect(beat.getByRole("switch", { name: t.goals.visible })).not.toBeChecked();

    await anna.goto("/einstellungen/personen");
    await expect(anna.getByText(t.goals.hidden)).toBeVisible();
  });

  await part("Anna imports two recipes, and is asked about the oil only once", async () => {
    const importRecipe = async (address: string) => {
      await go(anna, "recipes");
      await anna.getByRole("link", { name: t.recipes.add }).first().click();
      await anna.getByLabel(t.newRecipe.link).fill(`http://kochen.example${address}`);
      await press(anna, t.newRecipe.import);
      await expect(anna).toHaveURL(/\/pruefen/);
    };
    await importRecipe("/reispfanne");
    await expect(anna.getByRole("heading", { level: 2, name: OIL })).toBeVisible();
    await expect(anna.getByText(fill(t.review.open.one, { count: 1 }))).toBeVisible();
    await press(anna, t.review.accept);
    await expect(anna.getByRole("heading", { name: t.review.allDone })).toBeVisible();
    await anna.getByRole("link", { name: t.review.toRecipe }).click();
    // 2114.4 kcal and 172.2 g of protein for four
    await expect(anna.getByRole("definition").first()).toHaveText("529");
    await expect(anna.getByRole("definition").nth(1)).toHaveText("43 g");

    // Nothing to answer, so there is nothing to look through either.
    await importRecipe("/pasta");
    await expect(anna.getByRole("heading", { name: t.review.allDone })).toBeVisible();
  });

  await part("Anna enters what is in the cupboard, and scans a package that nobody knows yet", async () => {
    await go(anna, "stock");
    await enterStock(anna, "Teigwaren", "500");
    await enterStock(anna, "Pelati", "800");
    const scan = scanPage(anna, t);
    await anna.getByRole("link", { name: t.scan.title, exact: true }).click();
    await scan.type(RICE);
    await scan.button(t.scan.assign, t.scan.newProduct).click();
    await scan.sheet.getByRole("searchbox").fill("reis");
    await scan.sheet.getByRole("button", { name: /^Reis(?!\p{L})/u }).first().click();
    await scan.sheet.getByLabel(t.scan.sheet.weight).fill("500");
    await scan.sheet.getByLabel(t.scan.sheet.productName).fill("Basmati Reis");
    await inSheet(anna, t.actions.save).click();
    await expect(scan.line("Basmati Reis")).toContainText(whole("500 g"));
    // It is open, and most of it is gone.
    await go(anna, "stock");
    await enterStock(anna, "Reis", "120");
    await expectStock(anna, { Teigwaren: "500 g", Pelati: "800 g", Reis: "120 g" });
  });

  await part("they plan the week, and each sees their own totals", async () => {
    await go(anna, "week");
    await nextWeek(anna);
    await planOn(anna, "Montag");
    await inSheet(anna, new RegExp(STIR_FRY)).click();
    // How it is divided depends on what Beat keeps to himself.
    await expect(sheet(anna).getByText(t.plan.dividedLater)).toBeVisible();
    await inSheet(anna, t.plan.cookMore).click();
    await inSheet(anna, t.plan.cookMore).click();
    await submitPlan(anna);

    await planOn(anna, "Dienstag");
    await sheet(anna).getByText(t.slots.fruehstueck, { exact: true }).click();
    await inSheet(anna, t.plan.food).click();
    await sheet(anna).getByRole("combobox", { name: t.plan.food }).fill("haferflocken");
    await sheet(anna).getByRole("option", { name: "Haferflocken" }).first().click();
    await person(anna, "Beat").check();
    await person(anna, "Anna").uncheck();
    await sheet(anna).getByLabel(fill(t.plan.gramsFor, { name: "Beat" })).fill("100");
    await submitPlan(anna);

    // Everything for it is there, but for what everybody has anyway. The other one was on Monday.
    await planOn(anna, "Mittwoch");
    const suggested = sheet(anna).getByRole("heading", { name: t.suggestions.title }).locator("..").getByRole("button");
    // It has no picture, so its first letter stands on the plate.
    await expect(suggested).toHaveText([new RegExp(`^${PASTA[0]}${PASTA}${t.suggestions.all}`)]);
    await suggested.click();
    await submitPlan(anna);

    await planOn(anna, "Freitag");
    await inSheet(anna, t.plan.note).click();
    await sheet(anna).getByLabel(t.plan.noteText).fill("Fondue bei Oma");
    await submitPlan(anna);

    await open(anna, "Montag");
    await expect(day(anna, "Montag")).toContainText(whole("423 von 1’842 kcal"));
    await expect(day(anna, "Montag")).toContainText(whole("34 von 110 g Protein"));
    await expect(day(anna, "Montag")).toContainText(whole("2 Portionen übrig"));
    await open(anna, "Dienstag");
    await expect(meal(anna, "Dienstag", "Haferflocken")).toContainText("Beat");
    await expect(day(anna, "Dienstag")).not.toContainText("kcal");
    await open(anna, "Mittwoch");
    await expect(day(anna, "Mittwoch")).toContainText(whole("367 von 1’842 kcal"));
    await open(anna, "Freitag");
    await expect(day(anna, "Freitag")).toContainText(fill(t.week.uncounted.one, { count: 1 }));
    await open(anna, "Montag");
    await meal(anna, "Montag", STIR_FRY).click();
    await expect(person(anna, "Anna")).toHaveAccessibleDescription("0.8 Portionen · 423 kcal");
    await expect(person(anna, "Beat")).toHaveAccessibleDescription("1.2 Portionen");
    await anna.keyboard.press("Escape");

    await go(beat, "week");
    await nextWeek(beat);
    await open(beat, "Montag");
    await expect(day(beat, "Montag")).toContainText(whole("634 von 2’763 kcal"));
    await expect(day(beat, "Montag")).toContainText(whole("52 von 151 g Protein"));
    await expect(day(beat, "Montag")).toContainText(whole("11 von 97 g Fett · 79 von 339 g Kohlenhydrate"));
    await open(beat, "Dienstag");
    await expect(day(beat, "Dienstag")).toContainText(whole("381 von 2’763 kcal"));
    await open(beat, "Mittwoch");
    await expect(day(beat, "Mittwoch")).toContainText(whole("551 von 2’763 kcal"));
    // So they would be found on Anna's phone as well.
    expect((await beats.goalsReceived()).toSorted()).toEqual(Object.values(goals.beat).toSorted());
  });

  await part("Anna looks into the cupboard once more, and the list says what is missing", async () => {
    await go(anna, "shopping");
    await anna.getByRole("link", { name: t.shopping.first.action }).click();
    const question = (food: string) => anna.getByRole("listitem").filter({ has: anna.getByRole("heading", { level: 3, name: food, exact: true }) });
    const answer = (food: string, name: string) => question(food).getByRole("button", { name, exact: true }).click();
    // Of the pasta, the tins and the rice she has just said how much there is.
    await expect(anna.getByRole("listitem").getByRole("heading", { level: 3 })).toHaveCount(6);
    await answer("Pouletbrust", t.newList.none);
    await answer("Haferflocken", t.newList.none);
    await answer("Karotte", t.newList.some);
    await question("Karotte").getByLabel(t.newList.howMuch).fill("100");
    await answer("Rapsöl", t.newList.enough);
    await answer("Salz", t.newList.enough);
    // Nobody finds the pepper, so it goes onto the list as well.
    await press(anna, t.newList.submit);
    await expect(anna).toHaveURL("/einkauf");
    await expect.poll(() => linesOf(anna, "open")).toEqual([
      "Karotte: 4 Stück (320 g)", "Pouletbrust: 4 Stück (600 g)", "Haferflocken: 100 g", "Reis: 180 g", "Pfeffer",
    ]);
  });

  await part("in the shop, Beat ticks on his phone while Anna corrects an amount on hers", async () => {
    await timeIs("2027-03-01T17:30:00+01:00");
    await go(beat, "shopping");
    await go(anna, "shopping");
    await line(beat, "Pouletbrust").click();
    await expect(line(anna, "Pouletbrust")).toBeChecked(SOON);
    await details(anna, "Pouletbrust").click();
    await sheet(anna).getByLabel(t.shopping.grams).fill("650");
    const tickOthers = async () => {
      for (const food of ["Karotte", "Haferflocken", "Reis", "Pfeffer"]) await line(beat, food).click();
    };
    await Promise.all([inSheet(anna, t.shopping.changeAmount).click(), tickOthers()]);
    for (const phone of [anna, beat]) {
      await expect.poll(() => linesOf(phone, "ticked"), SOON).toEqual(TICKED);
      expect(await linesOf(phone, "open")).toEqual([]);
    }
  });

  await part("Anna wants to cook more after all, and then does not, and the list goes along with both", async () => {
    await go(anna, "week");
    const cook = async (step: string) => {
      await open(anna, "Montag");
      await meal(anna, "Montag", STIR_FRY).click();
      await inSheet(anna, step).click();
      await inSheet(anna, step).click();
      await inSheet(anna, t.actions.save).click();
      await expect(sheet(anna)).toHaveCount(0);
    };
    await cook(t.plan.cookMore);
    await expect(meal(anna, "Montag", STIR_FRY)).toContainText(whole("4 Portionen übrig"));
    // What Beat has ticked stays bought. Only what it does not cover comes on top.
    await expect.poll(() => linesOf(beat, "open"), SOON).toEqual([
      "Karotte Zusätzlich: 3 Stück (240 g)", "Pouletbrust Zusätzlich: 2 Stück (300 g)", "Reis Zusätzlich: 150 g",
    ]);
    await cook(t.plan.cookLess);
    await expect.poll(() => linesOf(beat, "open"), SOON).toEqual([]);
    expect(await linesOf(beat, "ticked")).toEqual(TICKED);
  });

  await part("at home, Anna scans the packages, and each belongs to a line that Beat has ticked", async () => {
    await timeIs("2027-03-01T18:15:00+01:00");
    // What is ticked counts as bought already, with the amount of the list.
    await expectStock(anna, { Reis: "300 g", Haferflocken: "100 g" });
    const scan = scanPage(anna, t);
    /** Holds a package of each in front of the camera, one after the other. */
    const scanBoth = async (lines: number) => {
      await expect(anna.getByRole("button", { name: t.scanner.start })).toBeVisible();
      await anna.context().grantPermissions(["camera"]);
      await press(anna, t.scanner.start);
      await expect(anna.getByRole("main").getByRole("heading", { level: 3 })).toHaveCount(lines, { timeout: 20_000 });
      await anna.getByRole("navigation").getByRole("link", { name: t.navigation.stock, exact: true }).click();
      await expect(anna.getByRole("heading", { level: 1, name: t.stock.title })).toBeVisible();
      // Or else the camera would start by itself and count both once more.
      await anna.context().clearPermissions();
      await anna.getByRole("link", { name: t.scan.title, exact: true }).click();
    };
    await anna.getByRole("link", { name: t.scan.title, exact: true }).click();
    await scanBoth(2);
    await expect(scan.line("Basmati Reis")).toContainText(whole(`500 g, ${t.scan.effects.counted}`));
    await scan.button(t.scan.assign, "Haferflocken").click();
    await inSheet(anna, t.actions.save).click();
    await expect(scan.line("Haferflocken")).toContainText(whole(`500 g, ${t.scan.effects.counted}`));
    await scanBoth(4);
    await expect(scan.line("Haferflocken").first()).toContainText(whole(`500 g, ${t.scan.effects.counted}`));
    await expectStock(anna, { Reis: "1.12 kg", Haferflocken: "1 kg", Karotte: "420 g", Pouletbrust: "650 g" });
    await go(beat, "shopping");
    await expect.poll(() => linesOf(beat, "ticked"), SOON).toEqual([
      "Pfeffer", "Reis: 1 kg", "Haferflocken: 1 kg", "Karotte: 4 Stück (320 g)", "Pouletbrust: 4 Stück (650 g)",
    ]);
  });

  await part("Beat cooks, divides the dish on the scales, and what was used is gone", async () => {
    await timeIs("2027-03-01T19:00:00+01:00");
    await go(beat, "week");
    await beat.getByRole("link", { name: fill(t.cooking.of, { title: STIR_FRY }) }).click();
    for (const _step of pages["/reispfanne"].recipeInstructions) await press(beat, t.cooking.next);
    await press(beat, t.cooking.dishUp);
    // 2350 − 850 = 1500 g, of which 20 % are for Anna and 30 % for Beat.
    await beat.getByLabel(t.cooking.weight).fill("2350");
    await beat.getByLabel(t.cooking.pot).fill("850");
    const plate = (name: string) => beat.getByRole("main").getByRole("listitem").filter({ hasText: name });
    await expect(plate("Anna")).toContainText(whole("300 g"));
    await expect(plate("Beat")).toContainText(whole("450 g"));
    await expect(plate(t.cooking.leftOver)).toContainText(whole("750 g"));
    await lookAtIt(beat);
    await press(beat, t.week.cooked);
    await expect(beat.getByRole("status").getByText(t.cooking.isCooked)).toBeVisible();
    await lookAtIt(beat);
    await beat.getByRole("link", { name: t.cooking.done }).click();
    await open(beat, "Montag");
    await expect(meal(beat, "Montag", STIR_FRY)).toContainText(t.week.cooked);
    await expectStock(anna, { Reis: "820 g", Pouletbrust: "50 g", Karotte: "20 g", Teigwaren: "500 g", Pelati: "800 g" });
  });

  await part("on Wednesday they ate something else, so the pasta did not take place and its food stays", async () => {
    await timeIs("2027-03-04T08:00:00+01:00");
    // By the next morning the app takes for granted that everything was eaten as planned.
    await expectStock(anna, { Haferflocken: "900 g", Teigwaren: "300 g", Pelati: "400 g" });
    await go(anna, "week");
    await open(anna, "Mittwoch");
    await meal(anna, "Mittwoch", PASTA).click();
    await inSheet(anna, t.week.skipped).click();
    await expect(sheet(anna)).toHaveCount(0);
    await expect(meal(anna, "Mittwoch", PASTA)).toContainText(t.week.skipped);
    await expect(day(anna, "Mittwoch")).not.toContainText("kcal");
    await expectStock(anna, { Haferflocken: "900 g", Teigwaren: "500 g", Pelati: "800 g" });
  });

  await part("the next week is the same again, and the new list has only what is missing", async () => {
    await timeIs("2027-03-07T10:00:00+01:00");
    await go(anna, "week");
    await nextWeek(anna);
    await press(anna, t.takeOver.title);
    // What did not take place only comes along if somebody wants it.
    await expect(inSheet(anna, "3 Mahlzeiten übernehmen")).toBeVisible();
    await sheet(anna).getByRole("checkbox", { name: new RegExp(PASTA) }).check();
    await inSheet(anna, "4 Mahlzeiten übernehmen").click();
    await expect(sheet(anna)).toHaveCount(0);
    await open(anna, "Montag");
    await expect(day(anna, "Montag")).toContainText(whole("423 von 1’842 kcal"));
    await open(anna, "Dienstag");
    await expect(meal(anna, "Dienstag", "Haferflocken")).toContainText("Beat");
    await open(anna, "Mittwoch");
    await expect(day(anna, "Mittwoch")).toContainText(whole("367 von 1’842 kcal"));
    await open(anna, "Freitag");
    await expect(meal(anna, "Freitag", "Fondue bei Oma")).toBeVisible();

    await go(anna, "shopping");
    await anna.getByRole("link", { name: t.shopping.newList }).first().click();
    // Everything was bought or checked within the last days.
    await expect(anna.getByRole("button", { name: t.newList.submit })).toBeVisible();
    await expect(anna.getByRole("heading", { name: t.newList.questions })).toHaveCount(0);
    await press(anna, t.newList.submit);
    await expect(anna).toHaveURL("/einkauf");
    await expect.poll(() => linesOf(anna, "open")).toEqual(["Karotte: 5 Stück (400 g)", "Pouletbrust: 4 Stück (600 g)"]);
    await go(beat, "shopping");
    await expect.poll(() => linesOf(beat, "open"), SOON).toEqual(["Karotte: 5 Stück (400 g)", "Pouletbrust: 4 Stück (600 g)"]);
  });

  await part("Beat signs out, and nothing of his stays on the phone", async () => {
    await go(beat, "week");
    await nextWeek(beat);
    await open(beat, "Montag");
    await expect(day(beat, "Montag")).toContainText(whole("634 von 2’763 kcal"));
    await beat.getByRole("link", { name: t.navigation.settings }).click();
    await press(beat, t.actions.signOut);
    await expect(beat).toHaveURL("/login");
    const kept = await beat.evaluate(async () => ({
      storage: [...Object.entries(localStorage), ...Object.entries(sessionStorage)],
      databases: await indexedDB.databases(),
      caches: await caches.keys(),
      workers: (await navigator.serviceWorker.getRegistrations()).length,
    }));
    expect(kept).toEqual({ storage: [], databases: [], caches: [], workers: 0 });
    // Only that somebody has signed in here before, and has put the advice about two-factor login away. Neither says who.
    expect((await beats.context.cookies()).map(({ name }) => name).sort()).toEqual(["known_device", "two_factor_later"]);
    for (let page = 0; page < 3; page++) {
      await beat.goBack();
      await expect(beat).toHaveURL(/\/login/);
      await expect(beat.getByLabel(t.fields.password, { exact: true })).toBeVisible();
      expect(goalsIn(await beat.locator("body").innerText())).toEqual([]);
    }
  });
});
