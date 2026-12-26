import { expect, type Locator, type Page, type Request, test } from "@playwright/test";
import postgres from "postgres";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { getStock } from "@/server/stock";
import { db } from "./db";
import { signIn } from "./household";
import { fillPantry } from "./pantry";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";
import { cookbook, foodNamed, planWeek } from "./swiss-week";

// The answer to any request can bring a renewed session. A browser that never gets to see it keeps the old token,
// which counts for half a minute and is then taken for a stolen copy.

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const monday = mondayOf(todayInZurich());
const nextWeek = `/?woche=${addDays(monday, 7)}`;
/** Longer than anybody has to wait. */
const LATE = { timeout: 13_000 };

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let underWay: Set<Request>;
test.beforeEach(async ({ page }) => {
  underWay = new Set();
  page.on("request", (request) => underWay.add(request));
  for (const end of ["requestfinished", "requestfailed"] as const) page.on(end as "requestfinished", (request) => underWay.delete(request));
  kitchen = await createKitchen();
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const addMeal = (page: Page) => page.getByRole("button", { name: fill(t.week.add, { day: "Dienstag" }) });
/** A recipe with one question left, which is what food that is. */
const OPEN_LINE = { ...LEEK_PIE, lines: { "2 EL Zauberpulver": LEEK_PIE.lines["2 EL Zauberpulver"] } };

const FOOD = /\/vorrat\/[0-9a-f-]{36}$/;
const sayMilkIsOut = (page: Page) =>
  page.locator("main li").filter({ has: page.getByText("Milch", { exact: true }) }).getByRole("button", { name: "Leer", exact: true }).click();

/** The next thing somebody does asks the server as well. */
async function leaveSheet(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: t.week.forward }).click();
}

/** The access token has expired, as after a quarter of an hour. */
const expireAccess = (page: Page) => page.context().clearCookies({ name: /access_token/ });

/** Links are loaded ahead, and any of these requests could renew the session instead of the one that a test is about. */
async function untilQuiet(page: Page) {
  let quietSince = Date.now();
  await expect.poll(async () => {
    if (underWay.size > 0) quietSince = Date.now();
    return Date.now() - quietSince;
  }, { intervals: [50] }).toBeGreaterThan(400);
}

/** Lets every renewal of a session wait until the returned function is called. */
async function holdRenewals(): Promise<() => Promise<void>> {
  const other = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const { promise: isOver, resolve: end } = Promise.withResolvers<void>();
  const { promise: isHeld, resolve: hold } = Promise.withResolvers<void>();
  const holding = other.begin(async (tx) => {
    await tx`select id from session for update`;
    hold();
    await isOver;
  });
  await Promise.race([isHeld, holding]);
  return async () => {
    end();
    await holding;
    await other.end();
  };
}

/** Whoever comes back after the next quarter of an hour must still be signed in. */
async function comeBackLater(page: Page) {
  await db`update session set rotated_at = rotated_at - interval '1 minute'`;
  await expireAccess(page);
  await page.goto("/einstellungen");
  await expect(page).toHaveURL("/einstellungen");
  expect(await db`select id from security_event where type = 'refresh_reused'`).toHaveLength(0);
}

/**
 * What `ask` asks for has to renew the session and is still waiting for that when `giveUp` makes the page lose its
 * interest.
 */
async function giveUpWhileRenewing(page: Page, path: RegExp, ask: () => Promise<void>, giveUp: () => Promise<void>) {
  await untilQuiet(page);
  const release = await holdRenewals();
  try {
    await expireAccess(page);
    await Promise.all([page.waitForRequest((request) => path.test(request.url())), ask()]);
    await giveUp();
  } finally {
    await release();
  }
  await untilQuiet(page);
  await comeBackLater(page);
}

test("somebody who types on in the search of the stock stays signed in", async ({ page }) => {
  await page.goto("/vorrat");
  const search = page.getByRole("searchbox");
  await giveUpWhileRenewing(
    page,
    /\/vorrat\/suche\?suche=rei$/,
    () => search.fill("rei"),
    async () => {
      const second = page.waitForRequest(/suche=reis$/);
      await search.fill("reis");
      await second;
    },
  );
});

test("so does somebody whose stock was saved without an answer in time", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await page.goto("/vorrat");
  await giveUpWhileRenewing(
    page,
    FOOD,
    () => sayMilkIsOut(page),
    () => expect(page.getByRole("banner").getByRole("alert").filter({ hasText: "Milch" })).toBeVisible(LATE),
  );
});

test("so does somebody who closes the app right after a tap, which still counts", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await page.goto("/vorrat");
  await untilQuiet(page);
  const later = await page.context().newPage();
  const release = await holdRenewals();
  try {
    await expireAccess(page);
    await Promise.all([page.waitForRequest(FOOD), sayMilkIsOut(page)]);
    await page.close();
  } finally {
    await release();
  }
  await expect.poll(async () => (await later.context().cookies()).map(({ name }) => name)).toContain("access_token");
  await comeBackLater(later);
  const milk = await foodNamed("Milch");
  expect((await getStock(kitchen.ctx, [milk])).get(milk)).toMatchObject({ state: "out" });
});

test("so does somebody who closes the earlier week before it is there", async ({ page }) => {
  await planWeek(kitchen, await cookbook(kitchen.ctx), monday);
  await page.goto(nextWeek);
  await giveUpWhileRenewing(page, /\/plan\/uebernehmen/, () => page.getByRole("button", { name: t.takeOver.title }).click(), () => leaveSheet(page));
});

for (const [what, path] of [["the list", /\/plan\/auswahl/], ["what stands out", /\/plan\/vorschlaege/]] as const) {
  test(`so does somebody who leaves the choice for a meal before ${what} is there`, async ({ page }) => {
    await cookbook(kitchen.ctx);
    await page.goto(nextWeek);
    await giveUpWhileRenewing(page, path, () => addMeal(page).click(), () => leaveSheet(page));
  });
}

test("so does somebody who types on while looking for the food of a line", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, OPEN_LINE);
  await page.goto(`/rezepte/${id}/pruefen`);
  const food = page.getByRole("combobox", { name: t.review.food });
  await food.fill("");
  await giveUpWhileRenewing(page, /\/rezepte\/lebensmittel\?q=meh$/, () => food.fill("meh"), async () => {
    const second = page.waitForRequest(/q=mehl$/);
    await food.fill("mehl");
    await second;
  });
});

test("so does somebody who changes the week quickly", async ({ page }) => {
  await page.goto("/");
  const forward = page.getByRole("link", { name: t.week.forward });
  await giveUpWhileRenewing(page, new RegExp(`woche=${addDays(monday, 7)}`), () => forward.click(), async () => {
    await forward.click();
    await page.getByRole("link", { name: t.navigation.recipes }).click();
  });
});

type Search = { open: (page: Page) => Promise<unknown>; field: (page: Page) => Locator; found: (page: Page) => Locator; words: [old: string, next: string] };
const searches: Record<string, Search> = {
  "of the stock": {
    open: (page) => page.goto("/vorrat"),
    field: (page) => page.getByRole("searchbox"),
    found: (page) => page.locator("main li"),
    words: ["reis", "butter"],
  },
  "for a meal": {
    open: async (page) => {
      await cookbook(kitchen.ctx);
      await page.goto(nextWeek);
      await addMeal(page).click();
    },
    field: (page) => page.getByRole("searchbox"),
    found: (page) => page.getByRole("dialog").locator("li"),
    words: ["magronen", "suppe"],
  },
  "for the food of a line": {
    open: async (page) => page.goto(`/rezepte/${await importRecipe(kitchen.ctx, OPEN_LINE)}/pruefen`),
    field: (page) => page.getByRole("combobox", { name: t.review.food }),
    found: (page) => page.getByRole("option"),
    words: ["reis", "butter"],
  },
};

for (const [name, { open, field, found, words: [old, next] }] of Object.entries(searches)) {
  test(`an old search ${name} that ends late changes nothing`, async ({ page }) => {
    const those = (word: string) => found(page).filter({ hasText: new RegExp(word, "i") });
    await open(page);
    for (const isLost of [false, true]) {
      const { promise: isNextThere, resolve: goOn } = Promise.withResolvers<void>();
      await page.route(new RegExp(`=${old}$`), async (route) => {
        await isNextThere;
        await (isLost ? route.abort() : route.continue());
      });
      await Promise.all([page.waitForRequest(new RegExp(`=${old}$`)), field(page).fill(old)]);
      await Promise.all([page.waitForResponse(new RegExp(`=${next}$`)), field(page).fill(next)]);
      await expect(those(next).first()).toBeVisible();
      goOn();
      await untilQuiet(page);
      await expect(those(next).first()).toBeVisible();
      await expect(those(old)).toHaveCount(0);
      await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveCount(0);
      await page.unrouteAll();
      await field(page).fill("");
    }
  });
}
