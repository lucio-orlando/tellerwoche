import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { loadDish } from "@/app/(cooking)/load-dish";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { recipeTranslation } from "@/db/schema/recipes";
import { addDays } from "@/domain/dates";
import type { Locale } from "@/i18n/locale";
import { AiLimitError, AiUnavailableError } from "@/server/ai/errors";
import type { ToTranslate } from "@/server/ai/provider";
import type { MemberCtx } from "@/server/ctx";
import { ForbiddenError } from "@/server/errors";
import { createFood } from "@/server/foods";
import { AiOffError } from "@/server/import/resolve-lines";
import { getWeek } from "@/server/plan";
import { getMissingTranslations, getRecipeLanguages, setRecipeLanguage, translateRecipe } from "@/server/recipe-translations";
import { archiveRecipe, createRecipe, getRecipe, inOriginal, listRecipes, removeIngredient, saveIngredient, saveRecipe } from "@/server/recipes";
import { getActiveList } from "@/server/shopping";
import { AFTER_CHANGE_MS, getCatchUp, startCatchUp, translateSoon } from "@/server/translation-queue";
import { fakeAi } from "../fake-ai";
import { startDatabase } from "./auth-helpers";
import { newList } from "./list-helpers";
import { line, newHousehold, plan } from "./plan-helpers";

// A Wednesday
const TODAY = "2026-12-30";
const TITLE = "Lauchpfanne mit Speck";
const LINES = ["500 g Lauch, in Ringen", "2 EL Zauberpulver"];
const STEPS = ["200 g Lauch in der Pfanne dünsten.", "Den Speck und die Zwiebeln dazugeben."];

/** What the AI makes of them. */
const SPANISH: Record<string, string> = {
  [TITLE]: "Puerros con beicon",
  [LINES[0]!]: "500 g de puerro, en aros",
  [LINES[1]!]: "2 cucharadas de polvo mágico",
  [STEPS[0]!]: "Rehogar 200 g de puerro en la sartén.",
  // It has a word of the second line, which the original does not.
  [STEPS[1]!]: "Añadir el beicon y las cebollas: un momento mágico.",
};
const translate = (text: string, language: Locale) =>
  language === "es" && Object.hasOwn(SPANISH, text) ? SPANISH[text] : `${text} (${language})`;

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let admin: MemberCtx;
let leek: string;
/** What the AI was asked. */
let asked: ToTranslate[];
const ai = (more: Parameters<typeof fakeAi>[0] = {}) => fakeAi({ translate, onTranslate: (wanted) => void asked.push(wanted), ...more });
const reading = (language: Locale, ctx = home): MemberCtx => ({ ...ctx, language });

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T11:00:00Z`) });
  await db.delete(household);
  asked = [];
  home = await newHousehold();
  admin = { ...home, role: "admin" };
  leek = await createFood(home, { name: "Lauch", section: "gemuese_fruechte", per100g: { kcal: 31, protein: 1, fat: 0, carbs: 5 } });
  return () => void vi.useRealTimers();
});

const newRecipe = (ctx = home, fields: { title?: string; steps?: string[] } = {}) =>
  createRecipe(ctx, { title: TITLE, servings: 2, steps: STEPS, servingsText: null, sourceUrl: null, imageId: null, ...fields }, [
    line(LINES[0]!, ctx === home ? { foodId: leek, quantity: { min: 500, max: 500 }, unit: "g" } : { status: "unresolved" }),
    line(LINES[1]!, { status: "unresolved" }),
  ]);
async function choose(...languages: Locale[]) {
  for (const language of languages) await setRecipeLanguage(admin, { language, isOn: true });
}
async function translated(...languages: Locale[]) {
  const id = await newRecipe();
  await choose(...languages);
  await translateRecipe(home, id, ai());
  return id;
}
const textsOf = async (ctx: MemberCtx, id: string) => {
  const { shown, ingredients } = await getRecipe(ctx, id);
  return { title: shown.title.text, steps: shown.steps.map(({ text }) => text), lines: ingredients.map(({ shownLine }) => shownLine.text) };
};
const stored = (id: string) => db.select().from(recipeTranslation).where(eq(recipeTranslation.recipeId, id));

describe("the languages of a household", () => {
  test("nobody pays for a language that no administrator has chosen", async () => {
    const id = await newRecipe();
    expect(await getRecipeLanguages(home)).toEqual([]);
    await translateRecipe(home, id, ai());
    expect(asked).toEqual([]);
    await expect(setRecipeLanguage(home, { language: "es", isOn: true })).rejects.toThrow(ForbiddenError);
    await expect(getMissingTranslations(home)).rejects.toThrow(ForbiddenError);
    expect(await getMissingTranslations(admin)).toEqual({ recipeIds: [], microUsd: 0 });
  });

  test("a language can be chosen, twice as well, and left out again", async () => {
    await choose("es", "de-CH", "es");
    expect((await getRecipeLanguages(home)).toSorted()).toEqual(["de-CH", "es"]);
    await setRecipeLanguage(admin, { language: "es", isOn: false });
    expect(await getRecipeLanguages(home)).toEqual(["de-CH"]);
    await expect(setRecipeLanguage(admin, { language: "pt" as Locale, isOn: true })).rejects.toThrow();
    expect(await getRecipeLanguages(await newHousehold())).toEqual([]);
  });

  test("a language that is left out keeps what has been paid for", async () => {
    const id = await translated("es");
    await setRecipeLanguage(admin, { language: "es", isOn: false });
    expect((await textsOf(reading("es"), id)).title).toBe("Puerros con beicon");
  });
});

describe("a translated recipe", () => {
  test("everybody sees it in their language, and the AI is only asked for the others", async () => {
    const id = await translated("de-CH", "es");
    expect(asked).toEqual([{ title: TITLE, texts: [TITLE, ...LINES, ...STEPS], languages: ["es"] }]);
    expect(await textsOf(reading("es"), id)).toEqual({
      title: "Puerros con beicon",
      lines: ["500 g de puerro, en aros", "2 cucharadas de polvo mágico"],
      steps: ["Rehogar 200 g de puerro en la sartén.", "Añadir el beicon y las cebollas: un momento mágico."],
    });
    const original = { title: TITLE, lines: LINES, steps: STEPS };
    expect(await textsOf(reading("de-CH"), id)).toEqual(original);
    // Nobody has chosen English, so whoever reads that sees the original and is told its language.
    expect(await textsOf(reading("en"), id)).toEqual(original);
    expect((await getRecipe(reading("en"), id)).shown).toMatchObject({ title: { text: TITLE, lang: "de" }, isTranslated: false });
    expect((await getRecipe(reading("es"), id)).shown).toMatchObject({ title: { text: "Puerros con beicon" }, isTranslated: true });
  });

  test("one whose language nobody can tell is translated for everybody, and also shown like that", async () => {
    const id = await newRecipe(home, { title: "Torta de alho-francês", steps: ["Misturar tudo muito bem."] });
    await choose("de-CH", "es");
    await translateRecipe(home, id, ai());
    expect(asked.map(({ languages }) => languages)).toEqual([["de-CH", "es"]]);
    expect((await textsOf(reading("es"), id)).steps).toEqual(["Misturar tudo muito bem. (es)"]);
    expect((await getRecipe(reading("en"), id)).shown).toMatchObject({ steps: [{ text: "Misturar tudo muito bem." }], isTranslated: false });
    expect((await getMissingTranslations(admin)).recipeIds).toEqual([]);
  });

  test("nobody pays for one that has been put away", async () => {
    const id = await newRecipe();
    await choose("es");
    await archiveRecipe(home, id);
    await translateRecipe(home, id, ai());
    expect(asked).toEqual([]);
  });

  test("the original stays, for its forms and for whoever wants to see it", async () => {
    const id = await translated("es");
    const recipe = await getRecipe(reading("es"), id);
    expect(recipe).toMatchObject({ title: TITLE, steps: STEPS });
    expect(recipe.ingredients.map(({ originalLine }) => originalLine)).toEqual(LINES);
    const { shown, ingredients } = inOriginal(recipe, "es");
    expect(shown).toEqual({ title: { text: TITLE, lang: "de" }, steps: STEPS.map((text) => ({ text, lang: "de" })), isTranslated: false });
    expect(ingredients.map(({ shownLine }) => shownLine)).toEqual(LINES.map((text) => ({ text, lang: "de" })));
  });

  test("both titles can be searched, and only by those who read the language", async () => {
    await translated("es");
    const titles = async (language: Locale, search: string) => (await listRecipes(reading(language), search)).map(({ title }) => title);
    expect(await titles("es", "puerros")).toEqual(["Puerros con beicon"]);
    expect(await titles("es", "LAUCH")).toEqual(["Puerros con beicon"]);
    expect(await titles("es", "beicon speck")).toEqual(["Puerros con beicon"]);
    expect(await titles("de-CH", "puerros")).toEqual([]);
    expect(await titles("es", "tomate")).toEqual([]);
  });

  test("a recipe called like something that every object has is no trouble", async () => {
    const id = await newRecipe(home, { title: "constructor", steps: ["__proto__", ...STEPS] });
    await choose("es");
    expect(await textsOf(reading("es"), id)).toMatchObject({ title: "constructor" });
    await translateRecipe(home, id, ai());
    expect(await textsOf(reading("es"), id)).toMatchObject({ title: "constructor (es)" });
  });

  test("other households neither see nor change it", async () => {
    const id = await translated("es");
    const neighbour = await newHousehold();
    await setRecipeLanguage({ ...neighbour, role: "admin" }, { language: "en", isOn: true });
    asked = [];
    await translateRecipe(neighbour, id, ai());
    expect(asked).toEqual([]);
    expect(await listRecipes(reading("es", neighbour), "puerros")).toEqual([]);
    expect((await stored(id)).map(({ language }) => language)).toEqual(["es"]);
  });
});

describe("what is asked again", () => {
  test("nothing, if nothing is missing", async () => {
    const id = await translated("es");
    await translateRecipe(home, id, ai());
    expect(asked).toHaveLength(1);
  });

  test("another amount is never shown, and not paid for twice", async () => {
    const id = await newRecipe();
    await choose("es");
    const wrong = { ...SPANISH, [LINES[0]!]: "50 g de puerro, en aros" };
    await translateRecipe(home, id, ai({ translate: (text) => wrong[text] }));
    const { ingredients } = await getRecipe(reading("es"), id);
    expect(ingredients.map(({ shownLine }) => shownLine)).toEqual([{ text: LINES[0], lang: "de" }, { text: SPANISH[LINES[1]!] }]);
    await translateRecipe(home, id, ai());
    expect(asked).toHaveLength(1);
  });

  test("a text that the AI has left out", async () => {
    const id = await newRecipe();
    await choose("es");
    await translateRecipe(home, id, ai({ translate: (text) => (text === STEPS[1] ? undefined : SPANISH[text]) }));
    expect((await textsOf(reading("es"), id)).steps).toEqual([SPANISH[STEPS[0]!], STEPS[1]]);
    await translateRecipe(home, id, ai());
    expect(asked[1]!.texts).toEqual([STEPS[1]]);
    expect((await textsOf(reading("es"), id)).steps[1]).toBe(SPANISH[STEPS[1]!]);
  });

  test("only what somebody has changed, and what is gone is forgotten", async () => {
    const id = await translated("es");
    const { version, ingredients } = await getRecipe(home, id);
    const changed = "Den Speck mit den Zwiebeln anbraten.";
    await saveRecipe(home, { id, version, title: TITLE, servings: 2, steps: [STEPS[0]!, changed] });
    await saveIngredient(home, id, { originalLine: "1 Prise Salz", quantity: null, unit: null, foodId: null, status: "unresolved" });
    await removeIngredient(home, id, ingredients[1]!);
    expect((await textsOf(reading("es"), id)).steps).toEqual([SPANISH[STEPS[0]!], changed]);
    await translateRecipe(home, id, ai());
    expect(asked[1]!.texts).toEqual(["1 Prise Salz", changed]);
    const [spanish] = await stored(id);
    expect(Object.keys(spanish!.texts).toSorted()).toEqual([TITLE, LINES[0], "1 Prise Salz", STEPS[0], changed].toSorted());
  });

  test("what somebody changes while the AI is at work", async () => {
    const id = await newRecipe();
    await choose("es");
    const changed = "Den Speck mit den Zwiebeln anbraten.";
    const change = async () => void (await saveRecipe(home, { id, version: 1, title: TITLE, servings: 2, steps: [STEPS[0]!, changed] }));
    await translateRecipe(home, id, ai({ onTranslate: change }));
    const [spanish] = await stored(id);
    expect(Object.keys(spanish!.texts)).not.toContain(STEPS[1]);
    expect((await textsOf(reading("es"), id)).steps).toEqual([SPANISH[STEPS[0]!], changed]);
    await translateRecipe(home, id, ai());
    expect(asked.map(({ texts }) => texts)).toEqual([[changed]]);
  });

  test("a language that is added later, and no other", async () => {
    const id = await translated("es");
    await choose("en");
    await translateRecipe(home, id, ai());
    expect(asked[1]).toEqual({ title: TITLE, texts: [TITLE, ...LINES, ...STEPS], languages: ["en"] });
    expect((await textsOf(reading("en"), id)).title).toBe(`${TITLE} (en)`);
    expect((await textsOf(reading("es"), id)).title).toBe(SPANISH[TITLE]);
  });

  test("two answers at the same time do not overwrite each other", async () => {
    const id = await newRecipe();
    await choose("es");
    const only = (some: string[]) => ai({ translate: (text) => (some.includes(text) ? SPANISH[text] : undefined) });
    await Promise.all([translateRecipe(home, id, only([TITLE, ...LINES])), translateRecipe(home, id, only(STEPS))]);
    expect(await textsOf(reading("es"), id)).toEqual({
      title: SPANISH[TITLE], lines: LINES.map((text) => SPANISH[text]), steps: STEPS.map((text) => SPANISH[text]),
    });
  });
});

describe("in the rest of the app", () => {
  test("a meal, the shopping list and its lines have the words of the reader", async () => {
    const id = await translated("es");
    await plan(home, { date: addDays(TODAY, 1), recipeId: id, eaters: [home.personId] });
    await newList(home, addDays(TODAY, 4));
    const titlesOf = async (ctx: MemberCtx) => (await getWeek(ctx, TODAY)).days.flatMap(({ meals }) => meals.map(({ title, titleLang }) => ({ title, titleLang })));
    expect(await titlesOf(reading("es"))).toEqual([{ title: SPANISH[TITLE], titleLang: undefined }]);
    expect(await titlesOf(reading("en"))).toEqual([{ title: TITLE, titleLang: "de" }]);
    const listOf = async (ctx: MemberCtx) => {
      const { items, meals } = (await getActiveList(ctx))!;
      return { items: items.map(({ text, textLang }) => [text, textLang]).toSorted(), meals: meals.map(({ title, titleLang }) => [title, titleLang]) };
    };
    expect(await listOf(reading("es"))).toEqual({ items: [[SPANISH[LINES[1]!], undefined], ["Lauch", undefined]], meals: [[SPANISH[TITLE], undefined]] });
    expect(await listOf(reading("en"))).toEqual({ items: [[LINES[1], "de"], ["Lauch", undefined]], meals: [[TITLE, "de"]] });
    expect(await listOf(home)).toEqual({ items: [[LINES[1], undefined], ["Lauch", undefined]], meals: [[TITLE, undefined]] });
  });

  test("whoever cooks sees the amounts of the original in the words of the translation, and can see the original", async () => {
    const id = await translated("es");
    const { original, ...dish } = (await loadDish(reading("es"), id))!;
    const german = (await loadDish(home, id))!;
    expect(german.original).toBeUndefined();
    expect(dish.title).toBe(SPANISH[TITLE]);
    // The first one is certain, so it has the name that the household gives its food.
    expect(dish.lines.map(({ text, food }) => [text, food])).toEqual([[SPANISH[LINES[0]!], "Lauch"], [SPANISH[LINES[1]!], "polvo mágico"]]);
    const factsOf = ({ lines, steps }: typeof german) => ({
      lines: lines.map(({ id, amount, hasAmount, isAsWritten }) => ({ id, amount, hasAmount, isAsWritten })),
      steps: steps.map(({ hasAmounts, needs }) => ({ hasAmounts, needs })),
    });
    expect(factsOf(dish)).toEqual(factsOf(german));
    expect(dish.steps[0]!.needs).toEqual([dish.lines[0]!.id]);
    expect(original).toMatchObject({ title: TITLE, titleLang: "de" });
    expect(original!.lines.map(({ text, lang }) => [text, lang])).toEqual(LINES.map((text) => [text, "de"]));
    expect(factsOf(original!)).toEqual(factsOf(german));
  });
});

describe("catching up", () => {
  /** An AI that takes its time. */
  const askedUntil = (answered: Promise<void>) => (wanted: ToTranslate) => {
    asked.push(wanted);
    return answered;
  };
  const ended = () => vi.waitFor(() => expect(getCatchUp(admin)?.isRunning).toBe(false), { timeout: 20_000 });

  test("counts only what is missing and on offer, and estimates what it costs", async () => {
    const [first, second, archived] = [await newRecipe(), await newRecipe(), await newRecipe()];
    await archiveRecipe(home, archived);
    await newRecipe(await newHousehold());
    await choose("es");
    const both = await getMissingTranslations(admin);
    expect(both.recipeIds.toSorted()).toEqual([first, second].toSorted());
    expect(both.microUsd).toBeGreaterThan(100);
    expect(both.microUsd).toBeLessThan(10_000);
    await translateRecipe(home, first, ai());
    const one = await getMissingTranslations(admin);
    expect(one.recipeIds).toEqual([second]);
    expect(one.microUsd).toBeLessThan(both.microUsd);
  });

  test("translates all of them and tells how far it is", async () => {
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(await newRecipe());
    await choose("es");
    expect(getCatchUp(admin)).toBeNull();
    const release = Promise.withResolvers<void>();
    await startCatchUp(admin, ["es"], ai({ onTranslate: () => release.promise }));
    expect(getCatchUp(admin)).toEqual({ total: 5, done: 0, isRunning: true, problem: null });
    // A second tap changes nothing.
    await startCatchUp(admin, ["es"], ai({ error: new Error("asked twice") }));
    release.resolve();
    await ended();
    expect(getCatchUp(admin)).toEqual({ total: 5, done: 5, isRunning: false, problem: null });
    for (const id of ids) expect((await textsOf(reading("es"), id)).title).toBe(SPANISH[TITLE]);
    expect((await getMissingTranslations(admin)).recipeIds).toEqual([]);
    vi.setSystemTime(new Date(`${TODAY}T12:30:00Z`));
    expect(getCatchUp(admin)).toBeNull();
  });

  test("leaves out a language whose cost nobody has seen", async () => {
    for (let i = 0; i < 4; i++) await newRecipe();
    await choose("es");
    const release = Promise.withResolvers<void>();
    // Somebody else has chosen one more since the page was loaded, and another one while it is running.
    await choose("en");
    await startCatchUp(admin, ["es"], ai({ onTranslate: askedUntil(release.promise) }));
    await vi.waitFor(() => expect(asked).toHaveLength(3));
    await choose("de-CH");
    release.resolve();
    await ended();
    expect(asked.map(({ languages }) => languages)).toEqual(Array.from({ length: 4 }, () => ["es"]));
    expect((await getMissingTranslations(admin)).recipeIds).toHaveLength(4);
  });

  test("waits for a recipe that is just being translated, and does not pay for it again", async () => {
    const id = await newRecipe();
    await choose("es");
    const release = Promise.withResolvers<void>();
    translateSoon(home, id, { isNew: true, ai: ai({ onTranslate: askedUntil(release.promise) }) });
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    // An import whose answer was lost, and is sent again.
    translateSoon(home, id, { isNew: true, ai: ai() });
    await startCatchUp(admin, ["es"], ai());
    expect(getCatchUp(admin)).toMatchObject({ total: 1, done: 0 });
    release.resolve();
    await ended();
    expect(asked).toHaveLength(1);
    expect((await textsOf(reading("es"), id)).title).toBe(SPANISH[TITLE]);
  });

  test("is for administrators, and needs the AI", async () => {
    await expect(startCatchUp(home, ["es"], ai())).rejects.toThrow(ForbiddenError);
    expect(() => getCatchUp(home)).toThrow(ForbiddenError);
    await expect(startCatchUp(admin, ["es"], null)).rejects.toThrow(AiOffError);
    expect(getCatchUp(admin)).toBeNull();
  });

  test("ends when the budget of the month is used up", async () => {
    for (let i = 0; i < 6; i++) await newRecipe();
    await choose("es");
    let answers = 0;
    const limited = ai({
      onTranslate: () => {
        if (++answers > 1) throw new AiLimitError("month", new Date());
      },
    });
    await startCatchUp(admin, ["es"], limited);
    await ended();
    expect(getCatchUp(admin)).toMatchObject({ total: 6, problem: "month" });
    expect(answers).toBeLessThanOrEqual(4);
    expect((await getMissingTranslations(admin)).recipeIds).toHaveLength(5);
  });

  test("goes on after one failure, and gives up after several in a row", async () => {
    for (let i = 0; i < 9; i++) await newRecipe();
    await choose("es");
    let answers = 0;
    const failing = (isFailing: (n: number) => boolean) => ai({
      onTranslate: () => {
        if (isFailing(++answers)) throw new AiUnavailableError();
      },
    });
    await startCatchUp(admin, ["es"], failing(() => true));
    await ended();
    expect(getCatchUp(admin)).toMatchObject({ total: 9, problem: "failed" });
    expect(answers).toBeLessThanOrEqual(5);
    answers = 0;
    await startCatchUp(admin, ["es"], failing((n) => n === 2));
    await ended();
    expect(getCatchUp(admin)).toEqual({ total: 9, done: 9, isRunning: false, problem: "failed" });
    expect((await getMissingTranslations(admin)).recipeIds).toHaveLength(1);
  });
});

describe("a recipe that is new or changed", () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  /** The database needs real time, which `vi.waitFor` would replace with the pretended one. */
  const settled = async (count: number) => {
    for (let i = 0; i < 400 && asked.length < count; i++) await db.execute(sql`select pg_sleep(0.01)`);
    await db.execute(sql`select pg_sleep(0.1)`);
    return asked.length;
  };

  test("a new one is translated at once", async () => {
    const id = await newRecipe();
    await choose("es");
    translateSoon(home, id, { isNew: true, ai: ai() });
    vi.advanceTimersByTime(1);
    expect(await settled(1)).toBe(1);
  });

  test("a changed one waits until somebody has finished", async () => {
    const id = await newRecipe();
    await choose("es");
    translateSoon(home, id, { ai: ai() });
    vi.advanceTimersByTime(AFTER_CHANGE_MS - 1);
    translateSoon(home, id, { ai: ai() });
    vi.advanceTimersByTime(AFTER_CHANGE_MS - 1);
    expect(await settled(0)).toBe(0);
    vi.advanceTimersByTime(1);
    expect(await settled(1)).toBe(1);
  });

  test("without the AI or at its limit, the recipe just stays as it is", async () => {
    const id = await newRecipe();
    await choose("es");
    translateSoon(home, id, { isNew: true });
    translateSoon(home, id, { isNew: true, ai: ai({ error: new AiLimitError("day", new Date()) }) });
    vi.advanceTimersByTime(1);
    expect(await settled(1)).toBe(1);
    expect((await textsOf(reading("es"), id)).title).toBe(TITLE);
  });
});
