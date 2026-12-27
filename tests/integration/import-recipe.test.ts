import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import type { RequestListener, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import foods from "../../data/foods.json";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { rateLimit } from "@/db/schema/security";
import { type FoodData, seedFoods } from "@/db/seed-foods";
import type { Quantity } from "@/domain/units";
import { AiLimitError, AiUnavailableError } from "@/server/ai/errors";
import type { IngredientLine, RecipeAi, SplitLine } from "@/server/ai/provider";
import type { MemberCtx } from "@/server/ctx";
import { ImportRunningError, NotFoundError } from "@/server/errors";
import { importFromText, importFromUrl, retrySplit, writeRecipe } from "@/server/import/import-recipe";
import { createSafeFetch } from "@/server/import/safe-fetch";
import { getRecipe, listRecipes, removeIngredient, saveIngredient } from "@/server/recipes";
import { ZodError } from "zod";
import { fakeAi } from "../fake-ai";
import { picture } from "../pictures";
import { countRows, startDatabase } from "./auth-helpers";
import { startWebsite } from "./local-web";

const NOBODY = "00000000-0000-4000-8000-000000000000";
const SITE = "http://kueche.example";
const PAGE = `${SITE}/lauchwaehe`;

let database: Awaited<ReturnType<typeof startDatabase>>;
let site: Awaited<ReturnType<typeof startWebsite>>;
let dataDir: string;
let respond: RequestListener;
let home: MemberCtx;
let neighbours: MemberCtx;

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "import-"));
  database = await startDatabase({ DATA_DIR: dataDir });
  await seedFoods(foods as FoodData);
  site = await startWebsite((request, response) => respond(request, response));
});
afterAll(async () => {
  await site.stop();
  await database.stop();
  await rm(dataDir, { recursive: true });
});
beforeEach(async () => {
  await rm(join(dataDir, "images"), { recursive: true, force: true });
  await db.delete(household);
  await db.delete(rateLimit);
  [home, neighbours] = [await memberOfNewHousehold(NOBODY), await memberOfNewHousehold(NOBODY.replace("0", "1"))];
  respond = (_request, response) => html(response, page());
});

async function memberOfNewHousehold(personId: string): Promise<MemberCtx> {
  const [added] = await db.insert(household).values({ name: "Zuhause" }).returning();
  return { userId: NOBODY, personId, sessionId: NOBODY, role: "member", locale: null, language: "de-CH", householdId: added!.id };
}

const html = (response: ServerResponse, body: string | Buffer) => {
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(body);
};
const RECIPE = {
  "@type": "Recipe",
  name: "Lauchwähe",
  recipeYield: "4 Personen",
  recipeIngredient: ["500 g Lauch, in Ringen", "300 g Hackfleisch", "2 dl Rahm", "Salz", "Backpapier"],
  recipeInstructions: ["Backen."],
};
const page = (fields: object = {}) =>
  `<title>x</title><script type="application/ld+json">${JSON.stringify({ ...RECIPE, ...fields })}</script>`;

const one = (amount: number): Quantity => ({ min: amount, max: amount });
type Parts = Omit<SplitLine, "index">;
const parts = (quantity: Quantity, unit: Parts["unit"], foodName: string | null, more: Partial<Parts> = {}): Parts => ({
  quantity, unit, foodName, note: null, kind: "food", ...more,
});
const LINES: Record<string, Parts> = {
  "500 g Lauch, in Ringen": parts(one(500), "g", "Lauch", { note: "in Ringen" }),
  "300 g Hackfleisch": parts(one(300), "g", "Hackfleisch"),
  "2 dl Rahm": parts(one(2), "dl", "Rahm"),
  Salz: parts(null, null, "Salz", { kind: "to_taste" }),
  Backpapier: parts(null, null, null, { kind: "not_food" }),
};

/** An AI that also writes down what it was asked. */
function listening(ai: RecipeAi) {
  const asked: string[] = [];
  return {
    ...ai,
    asked,
    readRecipe: (text: string) => (asked.push(text), ai.readRecipe(text)),
    splitLines: (lines: IngredientLine[]) => (asked.push(...lines.map(({ text }) => text)), ai.splitLines(lines)),
  };
}
const tools = (ai: RecipeAi | null = fakeAi({ lines: LINES }), totalMs?: number) => ({
  fetch: createSafeFetch(site.network, totalMs), ai,
});
async function imported(result: Promise<object>, ctx = home) {
  const answer = await result;
  if (!("recipeId" in answer)) throw new Error(`Failed: ${JSON.stringify(answer)}`);
  return { ...answer, recipe: await getRecipe(ctx, answer.recipeId as string) };
}
const importPage = (ai?: RecipeAi | null, ctx = home) => importFromUrl(ctx, PAGE, { tools: tools(ai) });
const idOf = async (name: string) =>
  (await db.select({ id: food.id }).from(food).where(and(eq(food.name, name), isNull(food.householdId))))[0]!.id;
const files = () => readdir(join(dataDir, "images")).catch(() => []);

describe("a page with recipe data", () => {
  test("becomes a recipe with nutrition, and confirms no guess by itself", async () => {
    const { recipe, ...result } = await imported(importPage());
    expect(result).toEqual({ recipeId: recipe.id });
    expect(recipe).toMatchObject({
      title: "Lauchwähe", servings: 4, servingsText: "4 Personen", steps: ["Backen."], sourceUrl: PAGE, imageId: null,
      uncertain: 1, total: { missing: 0 },
    });
    expect(recipe.ingredients).toMatchObject([
      { originalLine: "500 g Lauch, in Ringen", foodName: "Lauch", grams: 500, note: "in Ringen", status: "ok", uncertain: false },
      { foodName: "Rindshackfleisch", grams: 300, status: "ok", uncertain: true },
      { foodName: "Vollrahm", status: "ok", uncertain: false },
      { foodName: "Salz", status: "to_taste", uncertain: false },
      { foodId: null, status: "ignored", uncertain: false },
    ]);
    expect(recipe.total.macros.kcal).toBeGreaterThan(1000);
    expect(recipe.perServing!.macros.kcal).toBeCloseTo(recipe.total.macros.kcal / 4);
  });

  test("the address after redirects is kept", async () => {
    respond = (request, response) => {
      if (request.url === "/lauchwaehe") return html(response, page());
      response.writeHead(302, { location: "/lauchwaehe" }).end();
    };
    const { recipe } = await imported(importFromUrl(home, " kueche.example/kurz ".replace("kueche", "http://kueche"), { tools: tools() }));
    expect(recipe.sourceUrl).toBe(PAGE);
  });

  test("what the AI reads differently from the line needs a person", async () => {
    const ai = fakeAi({
      lines: {
        ...LINES,
        "500 g Lauch, in Ringen": parts(one(5000), "g", "Lauch"),
        "2 dl Rahm": parts(one(2), "dl", "Butter"),
        "300 g Hackfleisch": parts(null, null, null, { kind: "not_food" }),
      },
    });
    const { recipe } = await imported(importPage(ai));
    expect(recipe.ingredients.map(({ uncertain }) => uncertain)).toEqual([true, true, true, false, false]);
  });

  test.each<[string, RecipeAi | null, string]>([
    ["no key", null, "off"],
    ["no answer", fakeAi({ error: new AiUnavailableError("x") }), "failed"],
    ["the limit of the day", fakeAi({ error: new AiLimitError("day", new Date()) }), "day"],
    ["the limit of the month", fakeAi({ error: new AiLimitError("month", new Date()) }), "month"],
  ])("with %s, all lines are kept for sorting by hand", async (_name, ai, problem) => {
    const { recipe, ...result } = await imported(importPage(ai));
    expect(result).toEqual({ recipeId: recipe.id, ai: problem });
    expect(recipe.ingredients.map(({ originalLine }) => originalLine)).toEqual(RECIPE.recipeIngredient);
    expect(recipe.ingredients.every(({ status, isUnread }) => status === "unresolved" && isUnread)).toBe(true);
    expect(recipe.total).toEqual({ macros: { kcal: 0, protein: 0, fat: 0, carbs: 0 }, missing: 5 });
  });

  test("lines whose food the household has confirmed need no AI, and keep their own amount", async () => {
    const first = await imported(importPage());
    const [leek, mince] = first.recipe.ingredients;
    await saveIngredient(home, first.recipe.id, { ...mince!, foodId: await idOf("Rindshackfleisch"), quantity: one(250), unit: "g" });
    await saveIngredient(home, first.recipe.id, { ...leek!, status: "ok" });

    const ai = listening(fakeAi({ lines: LINES }));
    const second = await imported(importPage(ai));
    expect(ai.asked).toEqual(["2 dl Rahm", "Salz", "Backpapier"]);
    expect(second.recipe.ingredients).toMatchObject([
      { foodName: "Lauch", quantity: one(500), uncertain: false },
      { foodName: "Rindshackfleisch", quantity: one(300), uncertain: false },
      {}, {}, {},
    ]);
    const others = listening(fakeAi({ lines: LINES }));
    await importPage(others, neighbours);
    expect(others.asked).toHaveLength(5);
  });

  test("a corrected food is used for the same word in another line", async () => {
    const first = await imported(importPage());
    const mince = first.recipe.ingredients[1]!;
    await saveIngredient(home, first.recipe.id, { ...mince, foodId: await idOf("Zwiebel") });
    respond = (_request, response) => html(response, page({ recipeIngredient: ["800 g Hackfleisch"] }));
    const { recipe } = await imported(importPage(fakeAi({ lines: { "800 g Hackfleisch": parts(one(800), "g", "Hackfleisch") } })));
    expect(recipe.ingredients[0]).toMatchObject({ uncertain: false, grams: 800 });
    expect(recipe.ingredients[0]!.foodName).not.toBe("Rindshackfleisch");
  });

  test("everything is plain text, whatever the page and the AI send", async () => {
    respond = (_request, response) =>
      html(response, page({ name: "<img src=x onerror=alert(1)>Kuchen", recipeIngredient: ["1 <b>Ei</b>"], recipeInstructions: "javascript:x" }));
    const { recipe } = await imported(importPage(null));
    expect(recipe).toMatchObject({ title: "Kuchen", steps: ["javascript:x"], ingredients: [{ originalLine: "1 Ei" }] });
  });

  test("no transaction is open while the page or the AI takes its time", async () => {
    const open = async () => {
      const [row] = await db.execute<{ count: number }>(sql`
        select count(*)::int as count from pg_stat_activity
        where application_name = current_setting('application_name') and state = 'idle in transaction'`);
      return row!.count;
    };
    const seen: number[] = [];
    respond = async (_request, response) => {
      seen.push(await open());
      html(response, page());
    };
    const ai = fakeAi({ lines: LINES });
    await importPage({ ...ai, splitLines: async (lines) => (seen.push(await open()), ai.splitLines(lines)) });
    expect(seen).toEqual([0, 0]);
  });
});

describe("a page without recipe data", () => {
  const TEXT = "<title>x</title><h1>Lauchwähe</h1><p>500 g Lauch</p>";
  const recipe = { title: "Lauchwähe", servings: null, ingredientLines: ["500 g Lauch, in Ringen", "Salz"], steps: [], imageUrl: null };
  beforeEach(() => {
    respond = (_request, response) => html(response, TEXT);
  });

  test("is read by the AI", async () => {
    const ai = listening(fakeAi({ recipe, lines: LINES }));
    const { recipe: saved } = await imported(importPage(ai));
    expect(ai.asked).toEqual(["x\nLauchwähe\n500 g Lauch"]);
    expect(saved).toMatchObject({ title: "Lauchwähe", servings: null, sourceUrl: PAGE, perServing: null });
    expect(saved.ingredients).toMatchObject([{ foodName: "Lauch" }, { status: "to_taste" }]);
  });

  test("says so if it was too long to be read to its end", async () => {
    expect(await importPage(fakeAi({ recipe, lines: LINES, isCut: true }))).toEqual({ recipeId: expect.any(String), isCut: true });
  });

  test("fails with the reason if the AI finds no recipe or cannot be asked", async () => {
    expect(await importPage(fakeAi())).toEqual({ failed: "no_recipe" });
    expect(await importPage(null)).toEqual({ failed: "ai_unavailable", ai: "off" });
    expect(await importPage(fakeAi({ error: new AiLimitError("day", new Date()) }))).toEqual({ failed: "ai_unavailable", ai: "day" });
    expect(await listRecipes(home)).toEqual([]);
  });
});

describe("what the AI read is compared with the text", () => {
  const TEXT = "Lauchwähe\nZutaten für 4 Personen\n500 g Lauch, in Ringen\n2 dl Rahm\n3 Eier\nSalz\nZubereitung\nBacken.";
  const readAs = (ingredientLines: string[], servings: number | null = 4, text = TEXT) => {
    const lines = { ...LINES, "2 EL Butter": parts(one(2), "el", "Butter"), "5 dl Rahm": parts(one(5), "dl", "Rahm") };
    const ai = listening(fakeAi({ recipe: { title: "Lauchwähe", servings, ingredientLines, steps: [], imageUrl: null }, lines }));
    return imported(importFromText(home, text, { tools: tools(ai) })).then(({ recipe }) => ({ recipe, asked: ai.asked }));
  };

  test("a line that stands there is certain, and one that does not is a suggestion", async () => {
    const { recipe } = await readAs(["500 g Lauch, in Ringen", "5 dl Rahm", "2 EL Butter", "Salz"]);
    expect(recipe.ingredients).toMatchObject([
      { foodName: "Lauch", uncertain: false },
      { originalLine: "3 Eier" },
      { originalLine: "5 dl Rahm", foodName: "Vollrahm", uncertain: true },
      { originalLine: "2 EL Butter", foodName: "Butter", uncertain: true },
      { foodName: "Salz", uncertain: false },
    ]);
  });

  test("a line that the AI left out is added for a person, without another request", async () => {
    const { recipe, asked } = await readAs(["500 g Lauch, in Ringen", "Salz"]);
    expect(recipe.ingredients).toMatchObject([
      { originalLine: "500 g Lauch, in Ringen", isUnread: false },
      { originalLine: "2 dl Rahm", status: "unresolved", isUnread: true, isMissing: true },
      { originalLine: "3 Eier", status: "unresolved", isUnread: true },
      { originalLine: "Salz" },
    ]);
    expect(asked).toHaveLength(1);
  });

  test("servings that the text does not state are asked for, with what the AI read", async () => {
    expect((await readAs(["Salz"])).recipe).toMatchObject({ servings: 4, servingsText: null });
    expect((await readAs(["Salz"], 8)).recipe).toMatchObject({ servings: null, servingsText: "8" });
    const rated = "Tee\n4.5\n8 Personen haben das gekocht\nZutaten\nSalz";
    expect((await readAs(["Salz"], 8, rated)).recipe).toMatchObject({ servings: null, servingsText: "8" });
    expect((await readAs(["Salz"], null)).recipe).toMatchObject({ servings: null, servingsText: null });
  });

  test("the same for a page", async () => {
    respond = (_request, response) => html(response, "<h1>Lauchwähe</h1><p>Für 2 Personen</p><ul><li>500 g Lauch, in Ringen<li>2 dl Rahm</ul>");
    const recipe = { title: "Lauchwähe", servings: 2, ingredientLines: ["500 g Lauch, in Ringen", "5 dl Rahm"], steps: [], imageUrl: null };
    const { recipe: saved } = await imported(importPage(fakeAi({ recipe, lines: { ...LINES, "5 dl Rahm": parts(one(5), "dl", "Rahm") } })));
    expect(saved).toMatchObject({ servings: 2, ingredients: [{ uncertain: false }, { originalLine: "5 dl Rahm", uncertain: true }] });
  });
});

describe("pictures", () => {
  const withPicture = (answer: (response: ServerResponse) => void): RequestListener => (request, response) =>
    request.url === "/bild.jpg" ? answer(response) : html(response, page({ image: "/bild.jpg" }));
  const jpeg = async () => {
    const body = await picture().jpeg().toBuffer();
    return (response: ServerResponse) => void response.setHeader("content-type", "image/jpeg").end(body);
  };

  test("are kept with the recipe", async () => {
    respond = withPicture(await jpeg());
    const { recipe } = await imported(importPage());
    expect(await files()).toEqual([`${recipe.imageId}.webp`]);
  });

  test.each<[string, (response: ServerResponse) => void]>([
    ["is missing", (response) => void response.writeHead(404).end()],
    ["is none", (response) => void response.setHeader("content-type", "image/jpeg").end("no picture")],
    ["leads into the home network", (response) => void response.writeHead(302, { location: "http://192.168.1.1/" }).end()],
  ])("one that %s does not stop the import", async (_name, answer) => {
    respond = withPicture(answer);
    const { recipe } = await imported(importPage());
    expect(recipe).toMatchObject({ title: "Lauchwähe", imageId: null });
    expect(await files()).toEqual([]);
  });

  test("if they cannot be converted at all, the import goes on and the fault is logged", async () => {
    respond = withPicture(await jpeg());
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const node = process.execPath;
    process.execPath = "/nowhere/node";
    try {
      expect((await imported(importPage())).recipe.imageId).toBeNull();
      expect(log).toHaveBeenCalledWith("A picture could not be saved:", expect.any(String));
    } finally {
      process.execPath = node;
      log.mockRestore();
    }
  });

  test("do not stay behind if the recipe cannot be saved", async () => {
    respond = withPicture(await jpeg());
    await db.execute(sql`alter table recipe_ingredient add constraint broken check (false) not valid`);
    try {
      await expect(importPage()).rejects.toThrow();
    } finally {
      await db.execute(sql`alter table recipe_ingredient drop constraint broken`);
    }
    expect([await countRows("recipe"), await countRows("image"), await files()]).toEqual([0, 0, []]);
  });
});

describe("failures", () => {
  test.each<[string, RequestListener]>([
    ["blocked", (_request, response) => void response.writeHead(403).end()],
    ["not_found", (_request, response) => void response.writeHead(404).end()],
    ["network", (_request, response) => void response.writeHead(500).end()],
    ["wrong_type", (_request, response) => void response.setHeader("content-type", "application/pdf").end("x")],
    ["too_large", (_request, response) => html(response, Buffer.alloc(4_000_000, "x"))],
    ["unsafe_url", (_request, response) => void response.writeHead(302, { location: "http://127.0.0.1/" }).end()],
  ])("%s", async (reason, answer) => {
    respond = answer;
    expect(await importPage()).toEqual({ failed: reason });
  });

  test("timeout", async () => {
    respond = () => {};
    expect(await importFromUrl(home, PAGE, { tools: tools(null, 200) })).toEqual({ failed: "timeout" });
  });

  test.each(["", "Lauchwähe", "Lauchwähe Rezept", "ftp://kueche.example/", "file:///etc/passwd", "http://localhost:3000/", "http://[::1]/", "javascript:alert(1)", `${PAGE}?${"x".repeat(3000)}`])(
    "%j is no link to a page, and does not count",
    async (link) => {
      expect(await importFromUrl(home, link, { tools: tools() })).toEqual({ failed: "unsafe_url" });
      expect(await countRows("rate_limit")).toBe(0);
    },
  );
});

describe("limits", () => {
  test("20 imports per hour and person, links and texts together", async () => {
    respond = (_request, response) => void response.writeHead(404).end();
    for (let count = 0; count < 19; count++) expect(await importPage()).toEqual({ failed: "not_found" });
    await imported(importFromText(home, "Tee\n1 l Wasser", { tools: tools(null) }));
    expect(await importPage()).toEqual({ failed: "too_many" });
    expect(await importFromText(home, "Tee\n1 l Wasser", { tools: tools(null) })).toEqual({ failed: "too_many" });
    expect(await importPage(null, neighbours)).toEqual({ failed: "not_found" });
    // The activity shows attempts against logins, not somebody who likes to cook.
    expect(await countRows("security_event")).toBe(0);
  });

  test("one import per person at a time, and the next one can start after a failure", async () => {
    let release = () => {};
    const started = new Promise<void>((begin) => {
      respond = (_request, response) => {
        release = () => void response.writeHead(404).end();
        begin();
      };
    });
    const slow = importPage();
    await started;
    expect(await importPage()).toEqual({ failed: "busy" });
    release();
    expect(await slow).toEqual({ failed: "not_found" });
    respond = (_request, response) => html(response, page());
    await imported(importPage());
  });
});

describe("pasted text", () => {
  const TEXT = "Lauchwähe\nZutaten für 4 Personen\n500 g Lauch, in Ringen\nSalz\nZubereitung\nBacken.";

  test("without AI, is read by its headings and its lines", async () => {
    const { recipe, ...result } = await imported(importFromText(home, TEXT, { tools: tools(null) }));
    expect(result).toMatchObject({ ai: "off" });
    expect(recipe).toMatchObject({ title: "Lauchwähe", servings: 4, steps: ["Backen."], sourceUrl: null, total: { missing: 2 } });
    expect(recipe.ingredients.map(({ originalLine }) => originalLine)).toEqual(["500 g Lauch, in Ringen", "Salz"]);
  });

  test("is read by the AI if there is one, and by us if it does not answer", async () => {
    const read = { title: "Vom Modell", servings: 2, ingredientLines: ["Salz"], steps: [], imageUrl: null };
    expect((await imported(importFromText(home, TEXT, { tools: tools(fakeAi({ recipe: read, lines: LINES })) }))).recipe.title).toBe("Vom Modell");
    const broken = fakeAi({ error: new AiUnavailableError("x") });
    expect(await imported(importFromText(home, TEXT, { tools: tools(broken) }))).toMatchObject({ ai: "failed", recipe: { title: "Lauchwähe" } });
    expect(await importFromText(home, TEXT, { tools: tools(fakeAi()) })).toEqual({ failed: "no_recipe" });
  });

  test("keeps the link that did not work, if it is one", async () => {
    const source = async (link: string) => (await imported(importFromText(home, TEXT, { link, tools: tools(null) }))).recipe.sourceUrl;
    expect(await source(PAGE)).toBe(PAGE);
    expect(await source("https://anna:geheim@kueche.example/zopf")).toBe("https://kueche.example/zopf");
    expect(await source("javascript:alert(1)")).toBeNull();
    expect(await source("ftp://kueche.example/zopf")).toBeNull();
  });

  test("without a title, gets the one for that case", async () => {
    const { recipe } = await imported(importFromText(home, "Zutaten\n3 Eier", { untitled: "Ohne Titel", tools: tools(null) }));
    expect(recipe.title).toBe("Ohne Titel");
  });

  test("fails without ingredients, or if it is no recipe but a book", async () => {
    expect(await importFromText(home, "Hallo", { tools: tools(null) })).toEqual({ failed: "no_recipe" });
    expect(await importFromText(home, " ", { tools: tools(null) })).toEqual({ failed: "no_recipe" });
    expect(await importFromText(home, "1 Ei\n".repeat(10_000), { tools: tools(null) })).toEqual({ failed: "too_long" });
  });
});

test("a recipe written by hand gets the same help", async () => {
  const input = { title: "Lauchwähe", servings: 4, ingredientLines: ["500 g Lauch, in Ringen", " ", "300 g Hackfleisch"], steps: ["Backen."] };
  const { recipe } = await imported(writeRecipe(home, input, tools()));
  expect(recipe.ingredients).toMatchObject([{ foodName: "Lauch", uncertain: false }, { uncertain: true }]);
  await expect(writeRecipe(home, { ...input, title: " " }, tools())).rejects.toThrow(/title/);
  await expect(writeRecipe(home, { ...input, ingredientLines: ["x".repeat(501)] }, tools())).rejects.toThrow(/ingredientLines/);
});

describe("trying again after a lost answer", () => {
  const TEXT = "Lauchwähe\nZutaten\n500 g Lauch, in Ringen\nZubereitung\nBacken.";
  const READ = { title: "Lauchwähe", servings: null, ingredientLines: ["500 g Lauch, in Ringen"], steps: ["Backen."], imageUrl: null };
  const WRITTEN = { title: "Lauchwähe", servings: 4, ingredientLines: ["500 g Lauch, in Ringen"], steps: ["Backen."] };
  type Tools = ReturnType<typeof tools>;
  const reading = () => listening(fakeAi({ recipe: READ, lines: LINES }));
  const WAYS: [string, (newId: string, own: Tools, ctx?: MemberCtx) => Promise<object>][] = [
    ["a link", (newId, own, ctx = home) => importFromUrl(ctx, PAGE, { newId, tools: own })],
    ["a pasted text", (newId, own, ctx = home) => importFromText(ctx, TEXT, { newId, tools: own })],
    ["a recipe written by hand", (newId, own, ctx = home) => writeRecipe(ctx, { ...WRITTEN, newId }, own)],
  ];

  test.each(WAYS)("%s is there once, and neither the page nor the AI is asked again", async (_name, send) => {
    let visits = 0;
    respond = (_request, response) => (visits++, html(response, page()));
    const ai = reading();
    const newId = crypto.randomUUID();
    expect(await send(newId, tools(ai))).toEqual({ recipeId: newId });
    const [visited, asked, counted] = [visits, ai.asked.length, await countRows("rate_limit")];
    expect(await send(newId.toUpperCase(), tools(ai))).toEqual({ recipeId: newId });
    expect([visits, ai.asked.length, await countRows("rate_limit")]).toEqual([visited, asked, counted]);
    expect(await countRows("recipe")).toBe(1);
  });

  test.each(WAYS)("%s that is sent twice at the same moment is there once", async (_name, send) => {
    const newId = crypto.randomUUID();
    const answers = await Promise.all([send(newId, tools(reading())), send(newId, tools(reading()))]);
    expect(answers).toContainEqual({ failed: "busy" });
    expect(await countRows("recipe")).toBe(1);
    expect(await send(newId, tools())).toEqual({ recipeId: newId });
  });

  test("works also when the imports of this hour are used up", async () => {
    const newId = crypto.randomUUID();
    await importFromUrl(home, PAGE, { newId, tools: tools() });
    for (let count = 0; count < 19; count++) await importFromText(home, "Hallo", { tools: tools(null) });
    expect(await importPage()).toEqual({ failed: "too_many" });
    expect(await importFromUrl(home, PAGE, { newId, tools: tools() })).toEqual({ recipeId: newId });
  });

  test.each(WAYS)("%s with an ID of the neighbours, or with none, is refused before anything is asked", async (_name, send) => {
    const { recipeId } = (await imported(importPage(null, neighbours), neighbours)) as unknown as { recipeId: string };
    const ai = reading();
    await expect(send(recipeId, tools(ai))).rejects.toThrow(NotFoundError);
    for (const wrong of ["", "1", `${recipeId}0`]) await expect(send(wrong, tools(ai))).rejects.toThrow(ZodError);
    expect(ai.asked).toEqual([]);
    expect(await countRows("recipe")).toBe(1);
  });
});

describe("trying again to split the lines", () => {
  test("fills what is open, and leaves alone what a person has edited, added or removed", async () => {
    const { recipe } = await imported(importPage(null));
    const [leek, mince, cream] = recipe.ingredients;
    await saveIngredient(home, recipe.id, { ...leek!, status: "ignored" });
    await saveIngredient(home, recipe.id, { ...cream!, quantity: one(3), unit: "dl", status: "unresolved" });
    await saveIngredient(home, recipe.id, { originalLine: "2 dl Rahm", quantity: null, unit: null, foodId: null, status: "unresolved" });

    const ai = listening(fakeAi({ lines: LINES }));
    await retrySplit(home, recipe.id, {
      ...ai,
      splitLines: async (lines) => {
        await removeIngredient(home, recipe.id, mince!);
        return ai.splitLines(lines);
      },
    });
    expect(ai.asked).toEqual(["300 g Hackfleisch", "Salz", "Backpapier"]);
    expect((await getRecipe(home, recipe.id)).ingredients).toMatchObject([
      { id: leek!.id, status: "ignored" },
      { id: cream!.id, status: "unresolved", quantity: one(3) },
      { originalLine: "Salz", status: "to_taste" },
      { originalLine: "Backpapier", status: "ignored" },
      { originalLine: "2 dl Rahm", status: "unresolved", quantity: null },
    ]);
  });

  test("a line that somebody answers during the request keeps the answer", async () => {
    const { recipe } = await imported(importPage(null));
    const ai = fakeAi({ lines: LINES });
    await retrySplit(home, recipe.id, {
      ...ai,
      splitLines: async (lines) => {
        await saveIngredient(home, recipe.id, { ...recipe.ingredients[0]!, status: "ignored" });
        return ai.splitLines(lines);
      },
    });
    expect((await getRecipe(home, recipe.id)).ingredients[0]).toMatchObject({ status: "ignored", version: 2 });
  });

  test("a line with a food that was unknown is matched again without AI", async () => {
    respond = (_request, response) => html(response, page({ recipeIngredient: ["1 Schuss Zauberpulver"] }));
    const { recipe } = await imported(
      importPage(fakeAi({ lines: { "1 Schuss Zauberpulver": parts(one(1), "el", "Zauberpulver") } })),
    );
    expect(recipe.ingredients[0]).toMatchObject({ status: "unresolved", quantity: one(1), unit: "el", isUnread: false });
    const other = await imported(importFromText(home, "Tee\n2 EL Zauberpulver", { tools: tools(null) }));
    await saveIngredient(home, other.recipe.id, { ...other.recipe.ingredients[0]!, foodId: await idOf("Mehl"), quantity: one(2), unit: "el", status: "ok" });
    const ai = listening(fakeAi());
    await retrySplit(home, recipe.id, ai);
    expect(ai.asked).toEqual([]);
    expect((await getRecipe(home, recipe.id)).ingredients[0]).toMatchObject({ foodName: "Mehl", status: "ok", quantity: one(1) });
  });

  test("says why it did not work, and changes nothing", async () => {
    const { recipe } = await imported(importPage(null));
    await expect(retrySplit(home, recipe.id, fakeAi({ error: new AiLimitError("day", new Date()) }))).rejects.toThrow(AiLimitError);
    await expect(retrySplit(home, recipe.id, null)).rejects.toThrow(AiUnavailableError);
    expect(await getRecipe(home, recipe.id)).toEqual(recipe);
  });

  test("does not run beside another import of the same person", async () => {
    const { recipe } = await imported(importPage(null));
    const ai = fakeAi({ lines: LINES });
    await retrySplit(home, recipe.id, {
      ...ai,
      splitLines: async (lines) => {
        await expect(retrySplit(home, recipe.id, ai)).rejects.toThrow(ImportRunningError);
        return ai.splitLines(lines);
      },
    });
  });

  test("finds nothing in another household", async () => {
    const { recipe } = await imported(importPage(null));
    await expect(retrySplit(neighbours, recipe.id, fakeAi())).rejects.toThrow(NotFoundError);
  });
});

test("a recipe of 200 lines is imported in one go", async () => {
  const recipeIngredient = Array.from({ length: 200 }, (_, index) => `${index + 1} g Zutat${index}`);
  respond = (_request, response) => html(response, page({ recipeIngredient }));
  const lines = Object.fromEntries(recipeIngredient.map((text, index) => [text, parts(one(index + 1), "g", `Zutat${index}`)]));
  const { recipe } = await imported(importPage(fakeAi({ lines })));
  expect(recipe.ingredients.map(({ originalLine }) => originalLine)).toEqual(recipeIngredient);
});

test("the fixture page with messy text", async () => {
  const body = await readFile("tests/fixtures/pages/entities.html");
  respond = (_request, response) => html(response, body);
  const { recipe } = await imported(importPage(null));
  expect(recipe).toMatchObject({ title: "Kürbiscreme & Kräuteröl", servings: 5, total: { missing: 3 } });
});
