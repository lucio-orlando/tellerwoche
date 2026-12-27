import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Reader } from "@/db/client";
import { household } from "@/db/schema/people";
import { recipe, recipeIngredient, recipeTranslation } from "@/db/schema/recipes";
import { inRequests, usualTranslationCost } from "@/domain/ai-cost";
import { isFaithful } from "@/domain/faithful";
import { type Dictionary, type RecipeTexts, textsOf, type Wanted, wantedFor } from "@/domain/translation";
import { env } from "@/env";
import { type Locale, LOCALES } from "@/i18n/locale";
import type { RecipeAi } from "./ai/provider";
import type { MemberCtx } from "./ctx";
import { assertAdmin } from "./errors";
import { idInput } from "./ids";

// The recipes of a household in the languages that an administrator has chosen. When all of this happens is in
// src/server/translation-queue.ts, and what somebody sees of it in src/server/recipes.ts.

/** To join the translation for this reader to recipes. */
export const translationFor = ({ language }: MemberCtx) =>
  and(eq(recipeTranslation.recipeId, recipe.id), eq(recipeTranslation.language, language));

type Dictionaries = Partial<Record<Locale, Dictionary>>;

/** What a household still lacks, and about what the AI would cost for it. */
export type MissingTranslations = { recipeIds: string[]; microUsd: number };

export async function getRecipeLanguages(ctx: MemberCtx, reader: Reader = db): Promise<Locale[]> {
  const [own] = await reader.select({ languages: household.recipeLanguages }).from(household).where(eq(household.id, ctx.householdId));
  return own?.languages ?? [];
}

/** Without a language, nothing more is translated into it. What is there already stays, as it was paid for. */
export async function setRecipeLanguage(ctx: MemberCtx, input: { language: Locale; isOn: boolean }): Promise<void> {
  assertAdmin(ctx);
  const { language, isOn } = z.object({ language: z.enum(LOCALES), isOn: z.boolean() }).parse(input);
  const without = sql`array_remove(${household.recipeLanguages}, ${language})`;
  await db
    .update(household)
    .set({ recipeLanguages: isOn ? sql`array_append(${without}, ${language})` : without })
    .where(eq(household.id, ctx.householdId));
}

/** Those of the household, but only `within` these, if somebody has agreed to the cost of just them. */
const languagesWithin = async (ctx: MemberCtx, within: readonly Locale[]) =>
  (await getRecipeLanguages(ctx)).filter((language) => within.includes(language));

/** Of all recipes on offer, the newest first. */
export async function getMissingTranslations(ctx: MemberCtx, within: readonly Locale[] = LOCALES): Promise<MissingTranslations> {
  assertAdmin(ctx);
  const languages = await languagesWithin(ctx, within);
  if (languages.length === 0) return { recipeIds: [], microUsd: 0 };
  const recipes = await db
    .select({ id: recipe.id, title: recipe.title, steps: recipe.steps })
    .from(recipe)
    .where(and(eq(recipe.householdId, ctx.householdId), isNull(recipe.archivedAt)))
    .orderBy(sql`${recipe.createdAt} desc`, recipe.id);
  const [linesOf, knownOf] = await Promise.all([readLines(db, ctx), readKnown(db, ctx)]);
  const wanted = recipes
    .map(({ id, ...texts }) => ({ id, wanted: wantedFor({ ...texts, lines: linesOf.get(id) ?? [] }, languages, knownOf.get(id) ?? {}) }))
    .filter((missing) => missing.wanted.length > 0);
  const asked = wanted.flatMap((missing) => missing.wanted.map(({ texts, languages }) => ({ texts, languages: languages.length })));
  return { recipeIds: wanted.map(({ id }) => id), microUsd: usualTranslationCost(env.AI_MODEL, asked) };
}

/**
 * Asks the AI for everything that this recipe lacks, and for nothing if it lacks nothing. Every answer is stored at
 * once, so what was paid for stays even if the next one fails.
 */
export async function translateRecipe(ctx: MemberCtx, recipeId: string, ai: RecipeAi, within: readonly Locale[] = LOCALES): Promise<void> {
  const id = idInput.parse(recipeId);
  const languages = await languagesWithin(ctx, within);
  const texts = languages.length > 0 ? await readTexts(db, ctx, id) : undefined;
  if (!texts || texts.isArchived) return;
  const known = (await readKnown(db, ctx, id)).get(id) ?? {};
  for (const wanted of wantedFor(texts, languages, known)) {
    for (const part of inRequests(wanted.texts, wanted.languages.length)) {
      const answer = await ai.translate({ title: texts.title, texts: part, languages: wanted.languages });
      await store(ctx, id, checked({ ...wanted, texts: part }, answer));
    }
  }
}

/** With another amount, a translation is worth nothing. Such a text stands for itself, and nobody pays for it again. */
function checked({ texts, languages }: Wanted, answer: Dictionaries): [Locale, Dictionary][] {
  return languages.map((language) => {
    const given = answer[language] ?? {};
    const usable = texts.filter((text) => Object.hasOwn(given, text)).map((text) => [text, isFaithful(text, given[text]!) ? given[text]! : text]);
    return [language, Object.fromEntries(usable) as Dictionary];
  });
}

/** Keeps only what the recipe still says: it can have changed since the AI was asked. */
async function store(ctx: MemberCtx, recipeId: string, added: [Locale, Dictionary][]): Promise<void> {
  await db.transaction(async (tx) => {
    // Two answers for the same recipe would overwrite each other otherwise.
    const isOwn = and(eq(recipe.id, recipeId), eq(recipe.householdId, ctx.householdId));
    const [locked] = await tx.select({ id: recipe.id }).from(recipe).where(isOwn).for("no key update");
    const texts = locked && (await readTexts(tx, ctx, recipeId));
    if (!texts) return;
    const current = new Set(textsOf(texts));
    const known = (await readKnown(tx, ctx, recipeId)).get(recipeId) ?? {};
    for (const [language, more] of added) {
      const all = Object.entries({ ...known[language], ...more }).filter(([text]) => current.has(text));
      const texts = Object.fromEntries(all);
      await tx
        .insert(recipeTranslation)
        .values({ householdId: ctx.householdId, recipeId, language, texts })
        .onConflictDoUpdate({ target: [recipeTranslation.recipeId, recipeTranslation.language], set: { texts } });
    }
  });
}

/** Undefined if the household has no such recipe. */
async function readTexts(reader: Reader, ctx: MemberCtx, id: string): Promise<(RecipeTexts & { isArchived: boolean }) | undefined> {
  const [found] = await reader
    .select({ title: recipe.title, steps: recipe.steps, isArchived: sql<boolean>`${recipe.archivedAt} is not null` })
    .from(recipe)
    .where(and(eq(recipe.id, id), eq(recipe.householdId, ctx.householdId)));
  return found && { ...found, lines: (await readLines(reader, ctx, id)).get(id) ?? [] };
}

async function readLines(reader: Reader, ctx: MemberCtx, id?: string): Promise<Map<string, string[]>> {
  const rows = await reader
    .select({ recipeId: recipeIngredient.recipeId, line: recipeIngredient.originalLine })
    .from(recipeIngredient)
    .where(and(eq(recipeIngredient.householdId, ctx.householdId), id ? eq(recipeIngredient.recipeId, id) : undefined))
    .orderBy(asc(recipeIngredient.position), asc(recipeIngredient.id));
  return new Map([...Map.groupBy(rows, ({ recipeId }) => recipeId)].map(([recipeId, own]) => [recipeId, own.map(({ line }) => line)]));
}

async function readKnown(reader: Reader, ctx: MemberCtx, id?: string): Promise<Map<string, Dictionaries>> {
  const rows = await reader
    .select()
    .from(recipeTranslation)
    .where(and(eq(recipeTranslation.householdId, ctx.householdId), id ? eq(recipeTranslation.recipeId, id) : undefined));
  const byRecipe = Map.groupBy(rows, ({ recipeId }) => recipeId);
  return new Map([...byRecipe].map(([recipeId, own]) => [recipeId, Object.fromEntries(own.map(({ language, texts }) => [language, texts]))]));
}
