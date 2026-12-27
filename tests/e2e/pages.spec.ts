import { hash } from "@node-rs/argon2";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { addDays, todayInZurich } from "@/domain/dates";
import { messages } from "@/messages";
import type { MemberCtx } from "@/server/ctx";
import { createFood, updateFoodPrefs } from "@/server/foods";
import { saveMeal } from "@/server/plan";
import { getActiveList } from "@/server/shopping";
import { recordChange } from "@/server/stock";
import { admin, member } from "./app";
import { db } from "./db";
import { createHousehold, signIn } from "./household";
import { importRecipe, LEEK_PIE } from "./recipes";
import { HIDDEN_GOALS, HIDDEN_WEIGHT, HIDDEN_WEIGHT_FORM, secrets } from "./server-log";
import { startList, tick, write } from "./shopping";
import { weighed } from "./weights";

// Asks for every page there is, as a document and as the data that Next.js loads when somebody follows a link.
// What is behind the pages is in tests/integration/isolation.test.ts.

const t = messages.en;

/** The names that a page reads from the query of its address, or a function beside it to which it passes that on. */
function askedBy(file: string): string[] {
  const page = readFileSync(`src/app/${file}`, "utf8");
  const reader = /(?<![.\w])(\w+)\(await searchParams\)/.exec(page)?.[1];
  const from = reader && new RegExp(`\\b${reader}\\b[^}]*\\} from "(\\.[^"]+)"`).exec(page)?.[1];
  const code = page + (from ? readFileSync(`${join("src/app", dirname(file), from)}.ts`, "utf8") : "");
  const together = [...code.matchAll(/\{([^{}]*)\} = (?:\w+\.parse\()?(?:await searchParams|params\b)/g)].flatMap(([, names]) => names!.split(","));
  const single = [...code.matchAll(/await searchParams\)+\.(\w+)/g)].map(([, name]) => name!);
  const names = [...together, ...single].flatMap((name) => /\w+/.exec(name) ?? []);
  if (code.includes("searchParams") && names.length === 0) throw new Error(`Nobody knows what ${file} reads from its address`);
  return names;
}

/** Every page below src/app, without the folders that are only for sorting. */
const FILES = readdirSync("src/app", { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|\/)page\.tsx$/.test(file));
const PAGES = FILES.map((file) => ({
  // The page for connecting a phone looks like those for visitors, but is only for whoever has signed in.
  isPublic: file.startsWith("(public)/") && !file.includes("/zweiter-schritt/"),
  path: `/${file}`.replaceAll(/\/\([^)]+\)/g, "").replace(/\/page\.tsx$/, "") || "/",
  asks: askedBy(file),
}));
const inside = PAGES.filter(({ isPublic }) => !isPublic).map(({ path }) => path);

type Ids = { person: string; recipe: string; food: string; list: string; meal: string };
let own: Ids;
let foreign: Ids;
const stranger = { ...admin, email: "zoe@example.ch" };
/** Stands in every name and text of the other household. */
const WORD = "Zwetschge";

/** Something for every page to show. */
async function furnish(ctx: MemberCtx, word: string): Promise<Ids> {
  const food = await createFood(ctx, { name: `Linsen ${word}`, section: "vorrat", per100g: { kcal: 350, protein: 20, fat: 1, carbs: 50 } });
  await updateFoodPrefs(ctx, food, { displayName: `Berglinsen ${word}`, regular: true });
  await recordChange(ctx, { reason: "check", foodId: food, grams: 300 });
  await db`insert into product (household_id, code, name, food_id) values (${ctx.householdId}, ${"7640000000001"}, ${`Dose ${word}`}, ${food})`;
  const recipe = await importRecipe(ctx, { ...LEEK_PIE, title: `Wähe ${word}`, steps: [`Backen ${word}`] });
  const date = todayInZurich();
  await saveMeal(ctx, { type: "note", date, slot: "abendessen", text: `Auswärts ${word}`, eaters: [ctx.personId] });
  const meal = await saveMeal(ctx, { type: "recipe", date: addDays(date, 1), slot: "abendessen", recipeId: recipe, servingsToCook: 4, guests: 0, eaters: [ctx.personId] });
  await startList(ctx, addDays(date, 2));
  await write(ctx, `Kerzen ${word}`);
  await tick(ctx, `Kerzen ${word}`);
  const list = (await getActiveList(ctx))!.id;
  await startList(ctx, addDays(date, 3));
  return { person: ctx.personId, recipe, food, list, meal };
}

const memberOf = async (email: string): Promise<MemberCtx> => {
  const [row] = await db`select p.id, p.household_id, p.user_id from person p join "user" u on u.id = p.user_id where u.email = ${email}`;
  return { userId: row!.user_id, personId: row!.id, sessionId: row!.id, householdId: row!.household_id, role: "admin", locale: null, language: "de-CH" };
};

test.beforeAll(async () => {
  await createHousehold();
  const [household] = await db`insert into household (name) values (${`Haus ${WORD}`}) returning id`;
  const [user] = await db`insert into "user" (email, password_hash) values (${stranger.email}, ${await hash(stranger.password)}) returning id`;
  await db`
    insert into person (household_id, user_id, name, role, goals_visible)
    values (${household!.id}, ${user!.id}, ${`Zoe ${WORD}`}, 'admin', true)`;
  own = await furnish(await memberOf(admin.email), "Quitte");
  foreign = await furnish(await memberOf(stranger.email), WORD);
});

async function arrive(page: Page, login: typeof admin) {
  await signIn({ page, t }, login);
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
}

/** The addresses of a page. One with an ID has one for each of these IDs, whether or not it is of that kind. */
const addressesOf = (path: string, ids: Ids) =>
  path.includes("[") ? Object.values(ids).map((id) => path.replace(/\[\w+\]/, id)) : [path];

/** Everything the server sends for an address, without following it elsewhere. */
async function ask(request: APIRequestContext, address: string) {
  const askFor = (headers: Record<string, string>) =>
    request.get(address, { maxRedirects: 0, headers: { "accept-language": "en", ...headers } });
  const [page, data] = [await askFor({}), await askFor({ rsc: "1" })];
  const sent = (await page.text()) + (await data.text());
  expect(secrets().filter((secret) => sent.includes(secret)), address).toEqual([]);
  return { status: page.status(), location: page.headers().location, sent };
}

/** Fails if an answer holds these names or IDs, except for the ID that was asked for. */
function expectNothing(address: string, sent: string, names: RegExp, ids: Ids) {
  expect(names.exec(sent)?.[0], address).toBeUndefined();
  expect(Object.values(ids).filter((id) => !address.includes(id) && sent.includes(id)), address).toEqual([]);
}

test("without a login, every page leads to the login and says nothing", async ({ request }) => {
  expect(inside.length).toBeGreaterThan(20);
  for (const address of inside.flatMap((path) => addressesOf(path, own))) {
    const { status, location, sent } = await ask(request, address);
    expect([status, location], address).toEqual([307, "/login"]);
    expect(sent, address).not.toMatch(/Quitte|Zwetschge|Zuhause|Anna|Beat|Mia/);
  }
});

test("the pages for visitors do not say who lives here", async ({ request }) => {
  for (const { path } of PAGES.filter(({ isPublic }) => isPublic)) {
    const { status, sent } = await ask(request, path.replace("[token]", "x".repeat(43)));
    expect(status, path).toBe(200);
    expect(sent, path).not.toMatch(/Quitte|Zwetschge|Zuhause|Anna|Beat|Mia|@example/);
  }
});

test("no page shows anything of another household", async ({ page, browser }) => {
  await arrive(page, admin);
  for (const path of inside) {
    for (const address of addressesOf(path, foreign)) {
      const { status, sent } = await ask(page.request, address);
      expectNothing(address, sent, new RegExp(WORD), foreign);
      if (path.includes("[")) {
        // Nor whether there is such a thing elsewhere: the answer is that for an ID that nobody has.
        expect(status, address).toBe((await ask(page.request, path.replace(/\[\w+\]/, randomUUID()))).status);
        expect(sent, address).toContain(t.notFound.title);
      }
    }
  }
  // Nor with one of their IDs in the query, whatever it stands for there.
  const asking = PAGES.filter(({ isPublic, asks }) => !isPublic && asks.length > 0);
  expect(asking.length).toBeGreaterThan(5);
  for (const { path, asks } of asking) {
    for (const id of Object.values(foreign)) {
      const address = `${path.replace(/\[\w+\]/, path.startsWith("/plan/") ? own.meal : own.recipe)}?${new URLSearchParams(asks.map((name) => [name, id]))}`;
      expectNothing(address, (await ask(page.request, address)).sent, new RegExp(WORD), foreign);
    }
  }
  // The same pages show it to those who live there.
  const theirs = await (await browser.newContext()).newPage();
  await arrive(theirs, stranger);
  const pages = [
    "/", "/einkauf", "/vorrat", "/rezepte", `/rezepte/${foreign.recipe}`, `/rezepte/${foreign.recipe}/kochen`,
    `/plan/${foreign.meal}/kochen`, `/einkauf/frueher/${foreign.list}`, "/einstellungen/produkte", "/einstellungen/lebensmittel",
  ];
  for (const path of pages) {
    expect((await ask(theirs.request, path)).sent, path).toContain(WORD);
  }
  // Now that the first household has seen every page, nothing of it was kept for whoever comes next.
  for (const address of inside.flatMap((path) => addressesOf(path, own))) {
    expectNothing(address, (await ask(theirs.request, address)).sent, /Quitte|\b(Zuhause|Anna|Beat|Mia)\b/, own);
  }
  await theirs.context().close();
});

for (const [who, viewer, other] of [["a member", member, admin], ["an administrator", admin, member]] as const) {
  test(`no page shows ${who} the hidden goals or the weight of somebody else`, async ({ page }) => {
    const { kcal, protein, fat, carbs } = HIDDEN_GOALS;
    const { personId } = await memberOf(other.email);
    await db`update person set goal_kcal = null, goal_protein = null, goal_fat = null, goal_carbs = null, goals_visible = false`;
    await db`
      update person set goal_kcal = ${kcal}, goal_protein = ${protein}, goal_fat = ${fat}, goal_carbs = ${carbs} where id = ${personId}`;
    await db`delete from weight`;
    await weighed(personId, { 0: HIDDEN_WEIGHT });
    const isGoal = new RegExp(`(?<![\\w-])(${Object.values(HIDDEN_GOALS).join("|")})(?![\\w-])`);
    await arrive(page, viewer);
    for (const address of inside.flatMap((path) => addressesOf(path, { ...own, person: personId }))) {
      const { sent } = await ask(page.request, address);
      expect(sent, address).not.toMatch(isGoal);
      expect(sent, address).not.toMatch(HIDDEN_WEIGHT_FORM);
    }
    // Once they are visible, the week shows them.
    await db`update person set goals_visible = true where id = ${personId}`;
    expect((await ask(page.request, "/")).sent).toMatch(isGoal);
    // A weight never is. Everybody sees their own.
    expect((await ask(page.request, "/einstellungen/gewicht")).sent).not.toMatch(HIDDEN_WEIGHT_FORM);
    await weighed((await memberOf(viewer.email)).personId, { 0: HIDDEN_WEIGHT });
    expect((await ask(page.request, "/einstellungen/gewicht")).sent).toMatch(HIDDEN_WEIGHT_FORM);
  });
}
