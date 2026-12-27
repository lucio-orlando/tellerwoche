import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Reader, type Transaction } from "@/db/client";
import { product, productScan } from "@/db/schema/products";
import { parseBarcode } from "@/domain/barcode";
import { MAX_PACKAGE_GRAMS, questionAbout } from "@/domain/label";
import type { Macros } from "@/domain/nutrition";
import type { Extras } from "@/domain/strengths";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import { createFood, getFoods, lockFoods, type Match, matchFood, type NewFood, readNewFood, visibleFood } from "./foods";
import { idInput } from "./ids";
import { oneLine } from "./input";
import { changeList } from "./list-change";
import { lookupOpenFoodFacts } from "./open-food-facts";
import { bookPackage, type ListEffect } from "./purchases";
import { type Permit, tryAttempt } from "./rate-limit";

/** How often a household, and one person of it, can make the server ask Open Food Facts. */
const QUESTIONS_PER_MINUTE = 10;
const QUESTIONS_PER_DAY = 300;
const MINUTE_SEC = 60;
const DAY_SEC = 86_400;

const MAX_NAME = 100;
const MIN_PACKAGE_GRAMS = 0.1;

const barcodeInput = z.string().transform((raw, { addIssue }) => {
  const barcode = parseBarcode(raw);
  if (barcode) return barcode;
  addIssue({ code: "custom", message: "No barcode" });
  return z.NEVER;
});
/** The labels of a shop hold a price, so they stand for no product. */
const productCodeInput = barcodeInput.transform((barcode, { addIssue }) => {
  if (barcode.kind === "product") return barcode.code;
  addIssue({ code: "custom", message: "A label of the shop" });
  return z.NEVER;
});
const scanInput = z.object({ opId: idInput, barcode: barcodeInput });

const packageInput = { name: oneLine(MAX_NAME), grams: z.number().min(MIN_PACKAGE_GRAMS).max(MAX_PACKAGE_GRAMS).nullable() };
const linkInput = z.object({
  opId: idInput,
  barcode: productCodeInput,
  ...packageInput,
  name: packageInput.name.nullable(),
  // `readNewFood` reads the values of an own food, so that its errors name the same fields as elsewhere.
  food: z.looseObject({ id: idInput.optional(), areValuesSure: z.boolean().optional() }),
});
const changeInput = z.object({ id: idInput, version: z.int().min(1), ...packageInput, foodId: idInput });

type Named = { id: string; name: string };

export type Booked = {
  result: "booked";
  /** For `takeBackScan`. */
  scanId: string;
  product: Named;
  food: Named;
  /** What is in the package. Null for a food that is only tracked as there or not. */
  grams: number | null;
  list: ListEffect;
};

/** The household has not said yet which food is in it. Everything that the package says may be missing. */
export type NeedsFood = {
  result: "needs_food";
  code: string;
  name: string | null;
  grams: number | null;
  per100g: Partial<Macros>;
  extras: Extras;
  suggestion: (Named & { confidence: NonNullable<Match>["confidence"] }) | null;
};

export type NeedsWeight = { result: "needs_weight"; code: string; product: Named; food: Named };

export type ScanAnswer =
  | Booked
  | NeedsFood
  | NeedsWeight
  | { result: "unknown"; code: string }
  /** "limit": there were too many questions, and nobody was asked. "service": Open Food Facts gave no answer. */
  | { result: "not_reached"; code: string; reason: "limit" | "service"; retryAfterSec: number }
  | { result: "shop_label" };

export type LinkInput = {
  opId: string;
  barcode: string;
  name: string | null;
  grams: number | null;
  food: { id: string } | (NewFood & { areValuesSure?: boolean });
};

export type ProductView = { id: string; version: number; code: string; name: string; grams: number | null; food: Named };

/**
 * What a scanned package is, which is booked if the household knows it. The same `opId` counts once and always
 * gets the same answer, but with another code it is a `ConflictError`. No transaction is open while Open Food Facts is asked, which can take seconds.
 */
export async function handleScan(ctx: MemberCtx, input: { opId: string; barcode: string }): Promise<ScanAnswer> {
  const { opId, barcode } = scanInput.parse(input);
  if (barcode.kind === "shop_label") return { result: "shop_label" };
  const { code } = barcode;
  const known = await bookKnown(ctx, opId, code);
  if (known) return known;

  const found = await lookupOpenFoodFacts(code, { household: ctx.householdId, mayAsk: () => mayAsk(ctx) });
  // Somebody else can have scanned the same package and said what it is.
  const linked = await bookKnown(ctx, opId, code);
  if (linked) return linked;
  if (!found.answered) return { result: "not_reached", code, reason: found.reason, retryAfterSec: found.retryAfterSec };
  if (!found.product) return { result: "unknown", code };
  const { name, packageGrams, per100g, extras } = found.product;
  return { result: "needs_food", code, name, grams: packageGrams, per100g, extras, suggestion: name ? await suggest(ctx, name) : null };
}

/**
 * Says what a product is, and books the scan that waits for it. Whoever is first decides: if somebody has linked
 * the code before, only a missing weight is added, and no food is created. Before an own food
 * gets values that are hardly true, the answer is a question, see `questionAbout`. `areValuesSure` confirms them. An
 * `opId` that has booked a package of another code is a `ConflictError`, and nothing is saved.
 */
export async function linkProduct(ctx: MemberCtx, input: LinkInput): Promise<Booked | NeedsWeight | { result: "no_values" } | { result: "odd_energy" }> {
  const { opId, barcode: code, name, grams, food } = linkInput.parse(input);
  const chosen = food.id ? { id: food.id } : readNewFood(food);
  const question = "per100g" in chosen && !food.areValuesSure ? questionAbout(chosen.per100g) : null;
  if (question) return { result: question };
  return changeList(ctx, async (tx) => {
    const answered = await findBooked(tx, ctx, opId, code);
    if (answered) return answered;
    if (await findProduct(tx, ctx, code)) await addWeight(tx, ctx, code, grams);
    else {
      const foodId = "id" in chosen ? await visibleFood(ctx, chosen.id, tx) : await createFood(ctx, chosen, tx);
      const foodName = (await getFoods(ctx, [foodId], tx)).get(foodId)!.storedName;
      await tx.insert(product).values({
        householdId: ctx.householdId, code, name: name ?? foodName, foodId, packageGrams: grams,
      });
    }
    return book(tx, ctx, opId, (await findProduct(tx, ctx, code))!);
  });
}

/** All products of the household by name. */
export async function getProducts(ctx: MemberCtx): Promise<ProductView[]> {
  const rows = await db
    .select()
    .from(product)
    .where(eq(product.householdId, ctx.householdId))
    .orderBy(product.id);
  const foods = await getFoods(ctx, [...new Set(rows.map(({ foodId }) => foodId))]);
  const products = rows.map(({ id, version, code, name, packageGrams, foodId }) => ({
    id, version, code, name: nameOf({ name }, foods.get(foodId)!), grams: packageGrams, food: named(foods.get(foodId)!),
  }));
  return products.sort((a, b) => a.name.localeCompare(b.name, ctx.language));
}

/** Corrects a product for the packages from now on. What was scanned before stays, and can be taken back. */
export async function changeProduct(
  ctx: MemberCtx,
  input: { id: string; version: number; name: string; grams: number | null; foodId: string },
): Promise<void> {
  const { id, version, name, grams, foodId } = changeInput.parse(input);
  const isOwn = and(eq(product.householdId, ctx.householdId), eq(product.id, id));
  const [found] = await db.select({ name: product.name, foodId: product.foodId }).from(product).where(isOwn);
  if (!found) throw new NotFoundError();
  await visibleFood(ctx, foodId);
  const foods = await getFoods(ctx, [found.foodId, foodId]);
  // Whoever leaves the name as they see it has not given one, and in their language it would be wrong for the others.
  const stored = name === nameOf(found, foods.get(found.foodId)!) ? found.name : name;
  const changed = await db
    .update(product)
    .set({ name: stored, packageGrams: grams, foodId, version: version + 1 })
    .where(and(isOwn, eq(product.version, version)))
    .returning({ id: product.id });
  if (changed.length === 0) throw new ConflictError();
}

type ProductRow = typeof product.$inferSelect;

const named = ({ id, name }: Named): Named => ({ id, name });

/** A package without a name of its own is called like its food, which has another name in each language. */
const nameOf = ({ name }: { name: string }, food: { name: string; storedName: string }) => (name === food.storedName ? food.name : name);
const productOf = (found: Named, food: Parameters<typeof nameOf>[1]): Named => ({ id: found.id, name: nameOf(found, food) });

async function findProduct(reader: Reader, { householdId }: MemberCtx, code: string): Promise<ProductRow | undefined> {
  const [found] = await reader.select().from(product).where(and(eq(product.householdId, householdId), eq(product.code, code)));
  return found;
}

async function addWeight(tx: Transaction, { householdId }: MemberCtx, code: string, grams: number | null): Promise<void> {
  if (grams === null) return;
  await tx
    .update(product)
    .set({ packageGrams: grams, version: sql`${product.version} + 1` })
    .where(and(eq(product.householdId, householdId), eq(product.code, code), isNull(product.packageGrams)));
}

/** Undefined if the household does not know the code. That is read first, so that a new one locks nothing. */
async function bookKnown(ctx: MemberCtx, opId: string, code: string): Promise<Booked | NeedsWeight | undefined> {
  const answered = await findBooked(db, ctx, opId, code);
  if (answered) return answered;
  if (!(await findProduct(db, ctx, code))) return undefined;
  return changeList(ctx, async (tx) => book(tx, ctx, opId, (await findProduct(tx, ctx, code))!));
}

/** Part of a `changeList`, so the same request cannot be booked twice at once. */
async function book(tx: Transaction, ctx: MemberCtx, opId: string, found: ProductRow): Promise<Booked | NeedsWeight> {
  const answered = await findBooked(tx, ctx, opId, found.code);
  if (answered) return answered;
  const food = (await lockFoods(tx, ctx, [found.foodId])).get(found.foodId)!;
  if (food.tracking === "amount" && found.packageGrams === null) {
    return { result: "needs_weight", code: found.code, product: productOf(found, food), food: named(food) };
  }
  await bookPackage(tx, ctx, food, { ...found, opId });
  return (await findBooked(tx, ctx, opId, found.code))!;
}

async function findBooked(reader: Reader, ctx: MemberCtx, opId: string, code: string): Promise<Booked | undefined> {
  const [scan] = await reader
    .select({ foodId: productScan.foodId, grams: productScan.grams, list: productScan.effect, product: { id: product.id, name: product.name, code: product.code } })
    .from(productScan)
    .innerJoin(product, eq(product.id, productScan.productId))
    .where(and(eq(productScan.householdId, ctx.householdId), eq(productScan.opId, opId)));
  if (!scan) return undefined;
  if (scan.product.code !== code) throw new ConflictError();
  const food = (await getFoods(ctx, [scan.foodId], reader)).get(scan.foodId)!;
  return { result: "booked", scanId: opId, product: productOf(scan.product, food), food: named(food), grams: scan.grams, list: scan.list };
}

async function suggest(ctx: MemberCtx, name: string): Promise<NeedsFood["suggestion"]> {
  const match = await matchFood(ctx, name);
  if (!match) return null;
  const food = (await getFoods(ctx, [match.foodId])).get(match.foodId);
  return food ? { ...named(food), confidence: match.confidence } : null;
}

const mayAsk = ({ householdId, personId }: MemberCtx): Promise<Permit> =>
  tryAttempt([
    { key: `product-minute:${householdId}`, max: QUESTIONS_PER_MINUTE, windowSec: MINUTE_SEC },
    { key: `product-day:${personId}`, max: QUESTIONS_PER_DAY, windowSec: DAY_SEC },
  ]);
