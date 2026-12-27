import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { food, foodTerm } from "@/db/schema/foods";
import { household, person } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { product } from "@/db/schema/products";
import { recipeIngredient } from "@/db/schema/recipes";
import { shoppingOp } from "@/db/schema/shopping";
import { addDays, todayInZurich } from "@/domain/dates";
import { SECTIONS } from "@/domain/food";
import { createInvitation, createResetLink, listInvitations } from "@/server/access-tokens";
import { reserve } from "@/server/ai/usage";
import { login } from "@/server/auth";
import { confirmFoodName, createFood, savePortion, updateFoodPrefs } from "@/server/foods";
import { saveImage } from "@/server/import/images";
import { hashPassword } from "@/server/password";
import { saveMeal } from "@/server/plan";
import { setRecipeLanguage, translateRecipe } from "@/server/recipe-translations";
import { createRecipe } from "@/server/recipes";
import { saveSections } from "@/server/sections";
import { recordChange } from "@/server/stock";
import { setWeight } from "@/server/weights";
import { fakeAi } from "../fake-ai";
import { picture } from "../pictures";
import { from, PASSWORD, signIn, startDatabase, tokenOf } from "./auth-helpers";
import { Browser } from "./browser";
import { finderOf } from "./isolation-checks";
import { activeList, addItem, itemsOn, newList, setItem } from "./list-helpers";
import { grams, line, mark } from "./plan-helpers";
import { newProduct, scanPackage } from "./scan-helpers";
import { ledgerOf } from "./stock-helpers";

export const COMMON = { barcode: "7640000000001", line: "Körner nach Belieben" };

type Common = { rice: string; riceGrams: number; goals: number[]; weights: number[] };
export type Home = Awaited<ReturnType<typeof newHome>>;

/**
 * A household that has used everything there is, with rows in every table. `word` stands in every name and
 * text of it, so that nothing of it can show up elsewhere unnoticed. What several households have in common is
 * where they could get mixed up: `rice`, a food they share, of which they buy `riceGrams` at a time, and the
 * same barcode and line of a recipe, with an answer of their own. `goals` are those of Anna, the others have less,
 * and `weights` what Anna weighs today and weighed before. Beat weighs less, on the same days.
 */
export async function newHome(word: string, { rice, riceGrams, goals, weights }: Common) {
  const [added] = await db.insert(household).values({ name: `Haus ${word}` }).returning();
  const householdId = added!.id;
  const passwordHash = await hashPassword(PASSWORD);
  const goalsOf = { Anna: goals, Beat: goals.map((goal) => goal - 100), Mia: goals.map((goal) => goal - 200) };
  const newPerson = async (name: keyof typeof goalsOf, fields: Partial<typeof person.$inferInsert> = {}) => {
    const [goalKcal, goalProtein, goalFat, goalCarbs] = goalsOf[name];
    const values = { householdId, name: `${name} ${word}`, goalsVisible: false, goalKcal, goalProtein, goalFat, goalCarbs, ...fields };
    return (await db.insert(person).values(values).returning())[0]!.id;
  };
  const newLogin = async (name: "Anna" | "Beat", role: "admin" | "member") => {
    const email = `${name}.${word}@example.ch`.toLowerCase();
    const [login] = await db.insert(user).values({ email, passwordHash }).returning();
    await newPerson(name, { userId: login!.id, role });
    const browser = new Browser();
    return { email, browser, ctx: await signIn(email, PASSWORD, browser) };
  };
  const anna = await newLogin("Anna", "admin");
  const beat = await newLogin("Beat", "member");
  const { ctx } = anna;
  const mia = await newPerson("Mia");
  const otherDevice = (await signIn(anna.email)).sessionId;
  const weightsOf = { Anna: weights, Beat: weights.map((weight) => weight - 10_000) };
  for (const [daysAgo, weight] of weightsOf.Anna.entries()) await setWeight(ctx, { day: addDays(todayInZurich(), -daysAgo), weight, seen: null });
  for (const [daysAgo, weight] of weightsOf.Beat.entries()) await setWeight(beat.ctx, { day: addDays(todayInZurich(), -daysAgo), weight, seen: null });

  const invitation = tokenOf((await createInvitation(ctx, { personId: mia })).url);
  const resetLink = tokenOf((await createResetLink(ctx, beat.ctx.userId)).url);
  const [invited] = await listInvitations(ctx);

  const per100g = { kcal: 350, protein: 20, fat: 1, carbs: 50 };
  const lentils = await createFood(ctx, { name: `Linsen ${word}`, section: "vorrat", per100g });
  await updateFoodPrefs(ctx, lentils, { displayName: `Berglinsen ${word}`, regular: true });
  await savePortion(ctx, lentils, "packung", 400);
  await confirmFoodName(ctx, `Hülsenfrucht ${word}`, lentils);
  await updateFoodPrefs(ctx, rice, { displayName: `Reis ${word}`, regular: true });
  const salt = await createFood(ctx, { name: `Salz ${word}`, section: "gewuerze_oel", per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0 } });

  const image = await saveImage(ctx, await picture().png().toBuffer());
  const recipe = await createRecipe(
    ctx,
    {
      title: `Eintopf ${word}`, servings: 4, steps: [`Alles kochen ${word}`], servingsText: `4 Teller ${word}`,
      sourceUrl: `https://example.ch/${word}`, imageId: image,
    },
    [
      grams(200, lentils, { originalLine: `200 g Linsen ${word}`, note: `gespült ${word}` }),
      grams(100, rice, { originalLine: `100 g Reis ${word}` }),
      line(`etwas Geheimes ${word}`, { status: "unresolved" }),
      grams(5, salt, { originalLine: `5 g Salz ${word}` }),
      line(COMMON.line, { foodId: lentils, status: "to_taste" }),
    ],
  );
  await setRecipeLanguage(ctx, { language: "es", isOn: true });
  await translateRecipe(ctx, recipe, fakeAi());
  // Everything for it is there, so it can be suggested.
  await createRecipe(ctx, { title: `Suppe ${word}`, servings: 1, steps: [], servingsText: null, sourceUrl: null, imageId: null }, [grams(50, lentils)]);
  await db.update(recipeIngredient).set({ editedAt: new Date() }).where(and(eq(recipeIngredient.recipeId, recipe), eq(recipeIngredient.originalLine, COMMON.line)));
  const [ingredient, , unreadLine] = await db
    .select()
    .from(recipeIngredient)
    .where(eq(recipeIngredient.recipeId, recipe))
    .orderBy(recipeIngredient.position);

  const today = todayInZurich();
  const place = { slot: "abendessen", date: addDays(today, 1) } as const;
  const dishFor = (date: string) => ({
    ...place, date, type: "recipe" as const, recipeId: recipe, servingsToCook: 4, guests: 0, eaters: [ctx.personId, beat.ctx.personId],
  });
  const dish = await saveMeal(ctx, dishFor(place.date));
  const leftover = await saveMeal(ctx, {
    ...place, date: addDays(today, 2), type: "leftover", sourceMealId: dish, shares: { [ctx.personId]: 1000 },
  });
  const snack = await saveMeal(ctx, { ...place, type: "food", foodId: rice, gramsByPerson: { [ctx.personId]: 80 } });
  const note = await saveMeal(ctx, { ...place, type: "note", text: `Auswärts ${word}`, eaters: [ctx.personId] });
  const cooked = await saveMeal(ctx, { ...place, date: today, type: "food", foodId: rice, gramsByPerson: { [ctx.personId]: 70 } });
  await mark(ctx, cooked, "cooked");

  const closedList = await newList(ctx, addDays(today, 1));
  await newList(ctx, addDays(today, 2));
  const list = (await activeList(ctx))!.id;
  const manualItem = crypto.randomUUID();
  await addItem(ctx, list, `Kerzen ${word}`, { itemId: manualItem });
  const items = await itemsOn(list);
  const item = items.find(({ foodId }) => foodId === lentils)!.id;
  await setItem(ctx, items.find(({ foodId }) => foodId === rice)!.id, "bought");
  const code = await newProduct(ctx, salt, null, `Salzdose ${word}`);
  const [salts] = await db.select().from(product).where(eq(product.code, code));
  const scan = await scanPackage(ctx, lentils, 400);
  const riceScan = await scanPackage(ctx, rice, riceGrams);
  // Once an earlier purchase is taken back, this one is all that is sure.
  await recordChange(ctx, { reason: "bought", foodId: rice, grams: 100 });
  await db.insert(product).values({ householdId, code: COMMON.barcode, name: `Dose ${word}`, foodId: lentils });
  const changes = await ledgerOf(ctx);
  const sections = SECTIONS.map((section) => ({ section, label: null as string | null }));
  const renamed = sections.map(({ section }) => ({ section, label: `${section} ${word}` }));
  await saveSections(ctx, renamed, sections);
  await (await reserve(ctx, 1))(1);

  // Last, or Beat would need a code for the first session, and reading anything would settle the meal.
  await db
    .update(user)
    .set({ totpSecret: `secret-${word}`, totpEnabledAt: new Date(), recoveryCodes: [`code-${word}`] })
    .where(eq(user.id, beat.ctx.userId));
  await login({ email: beat.email, password: PASSWORD }, from("203.0.113.200"));
  const pastMeal = await saveMeal(ctx, { ...place, date: today, type: "food", foodId: rice, gramsByPerson: { [ctx.personId]: 60 } });
  await db.update(plannedMeal).set({ date: addDays(today, -1) }).where(eq(plannedMeal.id, pastMeal));

  const riceItem = (await itemsOn(list)).find(({ foodId }) => foodId === rice);
  // So old that the next request of the household forgets it.
  await db.insert(shoppingOp).values({ householdId, opId: crypto.randomUUID(), at: new Date("2026-01-01") });

  return {
    word, goals: goalsOf, weights: weightsOf, householdId, mia, otherDevice,
    /** Administrator, and a member. Both have a login. */
    anna: ctx, beat: beat.ctx,
    browser: anna.browser, beatsBrowser: beat.browser,
    invitation, resetLink, invitationId: invited!.id,
    lentils, salt, image, recipe, ingredient: ingredient!, unreadLine: unreadLine!,
    dish, leftover, snack, note, cooked, pastMeal, dishFor,
    list, closedList, item, manualItem,
    product: salts!, scan, sections: renamed,
    change: changes.find(({ reason }) => reason === "scan")!.id,
    riceScan, riceItem: riceItem!, riceChange: changes.find(({ foodId, reason }) => foodId === rice && reason === "bought")!.id,
  };
}

export type Homes = Awaited<ReturnType<typeof openHomes>>;

/** Two of them in a database of their own, with a way to find in an answer what belongs to one of them. */
export async function openHomes() {
  const dataDir = await mkdtemp(join(tmpdir(), "homes-"));
  let database: Awaited<ReturnType<typeof startDatabase>> | undefined;
  const close = async () => {
    await database?.stop();
    await rm(dataDir, { recursive: true });
  };
  try {
    // With a mail server, so that a change also leaves its mails. Nothing here ever sends them.
    database = await startDatabase({ DATA_DIR: dataDir, SMTP_URL: "smtp://127.0.0.1:9", MAIL_FROM: "essen@example.ch" });
    return { ...(await furnish()), close };
  } catch (error) {
    // Whatever goes wrong here as well, the first error is the one to see.
    await close().catch(() => {});
    throw error;
  }
}

async function furnish() {
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  const shared = { sourceName: null, householdId: null, section: "vorrat", tracking: "amount" } as const;
  const [rice] = await db.insert(food).values({ ...shared, sourceId: 1, name: "Reis", ...per100g }).returning();
  await db.insert(foodTerm).values({ foodId: rice!.id, term: "reis", use: "same" });
  const own = await newHome("Quitte", { rice: rice!.id, riceGrams: 500, goals: [19_861, 19_867, 19_889, 19_891], weights: [87_300, 87_900] });
  const foreign = await newHome("Zwetschge", { rice: rice!.id, riceGrams: 900, goals: [19_913, 19_919, 19_927, 19_937], weights: [91_700, 92_300] });
  return {
    own, foreign,
    rice: rice!.id,
    findOwn: await finderOf(own),
    findForeign: await finderOf(foreign),
  };
}
