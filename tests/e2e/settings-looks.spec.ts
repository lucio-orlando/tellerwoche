import { type Browser, expect, type Page, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { createFood } from "@/server/foods";
import { member } from "./app";
import { totpCode } from "./authenticator";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { addPackages } from "./scan-page";
import { everyDay, weighed } from "./weights";

// What the rules of the look say in numbers, for the settings and what stands above every page. How it all looks
// together is in the pictures of settings-screens.spec.ts and weight-screens.spec.ts.

test.describe.configure({ timeout: 120_000 });

const t = messages.en;
const SIZES = { phone: { width: 390, height: 844 }, "wide screen": { width: 1280, height: 800 } };

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
  await addPackages(kitchen.ctx);
  await createFood(kitchen.ctx, { name: "Smoked tofu", section: "fleisch_fisch", per100g: { kcal: 168, protein: 17.5, fat: 10, carbs: 1.2 } });
  await weighed(kitchen.anna, everyDay(40));
});

async function arrive(browser: Browser, viewport: { width: number; height: number }, who?: typeof member) {
  const isMobile = viewport.width < 900;
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, reducedMotion: "reduce" });
  const page = await context.newPage();
  await signIn({ page, t }, who);
  await expect(page).toHaveURL("/");
  return page;
}

/** What is filled on this page: the main buttons, and surfaces that belong to no control and no field. */
const filled = (page: Page) =>
  page.evaluate(() => {
    const colourOf = (token: string) => {
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.backgroundColor = `var(--${token})`;
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    };
    const [ink, ground] = [colourOf("ink"), colourOf("ground")];
    const CONTROL = "a, button, label, [role=group]:has([aria-pressed]), [role=img]";
    const mainButtons: string[] = [];
    const surfaces: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>("main *")) {
      const colour = getComputedStyle(element).backgroundColor;
      const { width, height } = element.getBoundingClientRect();
      if (width * height < 1 || /(, 0\)|\/ 0\))$/.test(colour) || colour === ground) continue;
      if (element.matches("a, button:not([aria-pressed], [role=switch])") && colour === ink) mainButtons.push(element.innerText);
      const isField = element.querySelector(":scope > :is(input, select, textarea)") !== null || element.matches("input, select, textarea");
      if (!isField && !element.closest(CONTROL)) surfaces.push(element.outerHTML.slice(0, 100));
    }
    return { mainButtons, surfaces };
  });

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`every screen has one main button at most, and no box around a hint, on a ${size}`, async ({ browser }) => {
    const page = await arrive(browser, viewport);
    const isCalm = async (where: string, mainButtons: string[]) => expect(await filled(page), where).toEqual({ mainButtons, surfaces: [] });
    const { save } = t.actions;
    const screens: [path: string, mainButtons: string[]][] = [
      ["", []], ["/ziele", [save]], ["/profil", [save]], ["/personen", [t.people.addSubmit]], [`/personen/${kitchen.mia}`, [save]],
      [`/personen/${kitchen.beat}`, [save]], ["/gewicht", [save]], ["/passwort", [t.password.submit]], ["/geraete", []], ["/aktivitaet", []],
      ["/produkte", []], ["/lebensmittel", []], ["/abteilungen", [save]], ["/ki", []], ["/zwei-faktor", [t.twoFactor.start]],
    ];
    for (const [path, mainButtons] of screens) {
      await page.goto(`/einstellungen${path}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await isCalm(path, mainButtons);
    }
    await page.getByRole("button", { name: t.twoFactor.start }).click();
    await expect(page.getByRole("img", { name: t.twoFactor.qrCode })).toBeVisible();
    await isCalm("scan", [t.twoFactor.confirm]);
    await page.getByRole("textbox", { name: t.fields.code }).fill(totpCode(await page.getByRole("definition").innerText()));
    await page.getByRole("button", { name: t.twoFactor.confirm }).click();
    await expect(page.getByRole("heading", { name: t.twoFactor.codes })).toBeVisible();
    await isCalm("codes", [t.twoFactor.codesDone]);
    await page.getByRole("button", { name: t.twoFactor.codesDone }).click();
    await expect(page.getByRole("button", { name: t.twoFactor.turnOff })).toBeVisible();
    await isCalm("two-factor login is on", []);
    await page.context().close();
  });
}

test("a notice about the login is a text above the page with a line below, and leaves the main button to the page", async ({ browser }) => {
  for (const viewport of Object.values(SIZES)) {
    const page = await arrive(browser, viewport);
    await page.context().clearCookies({ name: "two_factor_later" });
    await page.goto("/einstellungen/ziele");
    const notice = page.getByRole("region", { name: t.twoFactor.advised });
    await expect(notice.locator("svg").first()).toBeVisible();
    expect(await filled(page)).toEqual({ mainButtons: [t.actions.save], surfaces: [] });
    await expect(notice).toHaveCSS("border-width", "0px 0px 1px");
    await page.context().close();
  }
});

test("on a phone, the button that saves stands at the same place on every form, right above the navigation", async ({ browser }) => {
  for (const viewport of [SIZES.phone, { width: 360, height: 640 }]) {
    const page = await arrive(browser, viewport);
    const forms: [path: string, submit: string][] = [
      ["/einstellungen/ziele", t.actions.save], ["/einstellungen/profil", t.actions.save],
      ["/einstellungen/passwort", t.password.submit], ["/einstellungen/zwei-faktor", t.twoFactor.confirm],
    ];
    const places: number[] = [];
    for (const [path, submit] of forms) {
      await page.goto(path);
      if (submit === t.twoFactor.confirm) await page.getByRole("button", { name: t.twoFactor.start }).click();
      const button = page.getByRole("button", { name: submit, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      const { y, height } = (await button.boundingBox())!;
      const bar = (await page.getByRole("banner").boundingBox())!;
      places.push(bar.y - y - height);
    }
    expect(Math.max(...places), String(viewport.width)).toBeLessThanOrEqual(16);
    expect(new Set(places.map(Math.round)).size, String(viewport.width)).toBe(1);
    await page.context().close();
  }
});

test("the overview says who is signed in, and what is set behind its rows", async ({ browser }) => {
  await db`update person set goal_kcal = 2000, goal_protein = 100 where id = ${kitchen.anna}`;
  const page = await arrive(browser, SIZES.phone);
  await page.goto("/einstellungen");
  const row = (name: string) => page.getByRole("main").getByRole("link", { name });
  await expect(page.getByText(fill(t.settings.who, { name: "Anna" }))).toBeVisible();
  await expect(row(t.goals.title)).toContainText("2,000 kcal, 100 g protein");
  await expect(row(t.people.title)).toContainText("Anna, Beat and Mia");

  for (const name of ["Leo", "Zoe"]) await db`insert into person (household_id, name) select household_id, ${name} from person where id = ${kitchen.anna}`;
  await page.reload();
  await expect(row(t.people.title)).toContainText("Anna, Beat, Mia and 2 more");
  await page.context().close();
});

test("the overview has two columns on a wide screen, in the order in which it is read on a phone", async ({ browser }) => {
  const page = await arrive(browser, SIZES.phone);
  await page.goto("/einstellungen");
  const { theme, you, household, security } = t.settings;
  const titles = [theme.title, you, household, security, t.foodSource.title];
  const headings = page.getByRole("main").getByRole("heading", { level: 2 });
  await expect(headings).toHaveText(titles);
  const lefts = () => headings.evaluateAll((all) => all.map((heading) => Math.round(heading.closest("section")!.getBoundingClientRect().left)));
  expect(new Set(await lefts()).size).toBe(1);
  await page.context().close();

  for (const width of [900, 1280]) {
    const wide = await arrive(browser, { width, height: 800 });
    await wide.goto("/einstellungen");
    const sections = wide.getByRole("main").locator("section");
    await expect(sections.getByRole("heading", { level: 2 })).toHaveText(titles);
    const boxes = await sections.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect));
    const [first, second] = [boxes.slice(0, 3), boxes.slice(3)];
    expect(new Set(first.map(({ left }) => left)).size, String(width)).toBe(1);
    expect(new Set(second.map(({ left }) => left)).size, String(width)).toBe(1);
    expect(second[0]!.left).toBeGreaterThan(first[0]!.right + 20);
    // The headings of both begin on one line, although their letters are not equally large.
    expect(Math.abs(second[0]!.top - first[0]!.top)).toBeLessThan(5);
    // One below the other in each, down to the last row.
    for (const column of [first, second]) for (const [at, box] of column.entries()) if (at > 0) expect(box.top).toBeGreaterThanOrEqual(column[at - 1]!.bottom);
    await wide.context().close();
  }
});

test("the chosen shop section looks different from the one under the mouse", async ({ browser }) => {
  const page = await arrive(browser, SIZES["wide screen"]);
  await page.goto("/einstellungen/abteilungen");
  const rows = page.locator("main ol label");
  const colourOf = (place: number) => rows.nth(place).evaluate((row) => getComputedStyle(row).backgroundColor);
  const atRest = await colourOf(4);
  await rows.nth(1).click();
  await rows.nth(3).hover();
  const [chosen, hovered] = [await colourOf(1), await colourOf(3)];
  expect(new Set([atRest, chosen, hovered]).size).toBe(3);
  // Neither does the mouse take the look of the chosen one away.
  await rows.nth(1).hover();
  expect(await colourOf(1)).toBe(chosen);
  await page.context().close();
});

test("whatever opens something says so, and rows look alike in all lists", async ({ browser }) => {
  const page = await arrive(browser, SIZES.phone);
  for (const path of ["/gewicht", "/produkte", "/lebensmittel"]) {
    await page.goto(`/einstellungen${path}`);
    const rows = page.locator("main ul button");
    await expect(rows.first()).toBeVisible();
    for (const row of await rows.all()) await expect(row.locator("svg.lucide-chevron-right")).toBeVisible();
  }
  const sizeOf = async (path: string, title: string) => {
    await page.goto(`/einstellungen${path}`);
    return page.locator("main ul").getByText(title, { exact: true }).evaluate((element) => getComputedStyle(element).fontSize);
  };
  const size = await sizeOf("", t.people.title);
  expect(await sizeOf("/produkte", "Barilla Penne Rigate")).toBe(size);
  expect(await sizeOf("/lebensmittel", "Smoked tofu")).toBe(size);
  await page.context().close();
});

test("the languages are rows like all others, with nothing around them, and the whole row chooses", async ({ browser }) => {
  for (const viewport of Object.values(SIZES)) {
    const page = await arrive(browser, viewport);
    // Not on the overview, which has two columns on a wide screen.
    await page.goto("/einstellungen/personen");
    const width = (await page.locator("main li a").first().boundingBox())!.width;
    await page.goto("/einstellungen/profil");
    const rows = page.locator("main label").filter({ has: page.getByRole("radio") });
    // And one more, for the language of the device.
    await expect(rows).toHaveCount(LOCALES.length + 1);
    for (const row of await rows.all()) {
      const box = (await row.boundingBox())!;
      expect(box.width).toBe(width);
      expect(box.height).toBeGreaterThanOrEqual(56);
      expect(await row.evaluate((element) => [getComputedStyle(element).borderWidth, getComputedStyle(element).boxShadow])).toEqual(["0px", "none"]);
      await row.click({ position: { x: box.width - 6, y: 6 } });
      await expect(row.getByRole("radio")).toBeChecked();
    }
    await page.context().close();
  }
});

test("the course of the weight has no colour of a day", async ({ browser }) => {
  const page = await arrive(browser, SIZES.phone);
  await page.goto("/einstellungen/gewicht");
  const colours = await page.getByRole("img", { name: /kg/ }).evaluate((chart) => {
    const used = [...chart.querySelectorAll("line, circle, path")].map((element) => {
      const { fill, stroke } = getComputedStyle(element);
      return [element.tagName, element.tagName === "circle" ? fill : stroke].join(" ");
    });
    const probe = document.body.appendChild(document.createElement("i"));
    const colourOf = (token: string) => {
      probe.style.color = `var(--${token})`;
      return getComputedStyle(probe).color;
    };
    const wanted = [`line ${colourOf("line")}`, `circle ${colourOf("muted")}`, `path ${colourOf("ink")}`];
    probe.remove();
    return { used: [...new Set(used)].sort(), wanted: wanted.sort() };
  });
  expect(colours.used).toEqual(colours.wanted);
  await page.context().close();
});

test("on a phone, nothing that has the focus lies behind the button that saves", async ({ browser }) => {
  const page = await arrive(browser, { width: 360, height: 560 });
  for (const path of ["/ziele", "/profil", `/personen/${kitchen.mia}`]) {
    await page.goto(`/einstellungen${path}`);
    const save = page.getByRole("button", { name: t.actions.save });
    // React shows what comes later with the page a moment after it has loaded.
    await expect(save).toBeVisible();
    await page.evaluate(() => document.getElementById("content")!.focus());
    for (let presses = 0; ; presses++) {
      await page.keyboard.press("Tab");
      if (await save.evaluate((button) => button === document.activeElement)) break;
      expect(presses, "The focus never comes to the button").toBeLessThan(20);
      const focused = await page.evaluate(() => {
        const { bottom, height } = document.activeElement!.getBoundingClientRect();
        return { what: document.activeElement!.outerHTML.slice(0, 90), bottom, height };
      });
      const bar = (await save.boundingBox())!;
      expect(focused.bottom, `${path}: ${focused.what}`).toBeLessThanOrEqual(bar.y);
    }
  }
  await page.context().close();
});

test("a page that is not there says so within the app, without a second page around it", async ({ browser }) => {
  for (const width of [390, 1280]) {
    const page = await arrive(browser, { width, height: 700 });
    await page.goto("/einstellungen/personen/nobody");
    await expect(page.getByRole("heading", { name: t.notFound.title })).toBeVisible();
    await expect(page.locator("main")).toHaveCount(1);
    await expect(page.getByRole("link", { name: t.settings.title })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight), `${width}`).toBeLessThanOrEqual(700);
    await page.context().close();
  }
});
