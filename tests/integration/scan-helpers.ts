import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { product } from "@/db/schema/products";
import type { MemberCtx } from "@/server/ctx";
import { handleScan, linkProduct } from "@/server/products";

/** EAN-13 codes with the right check digit, a new one each time. */
let lastCode = 0;
export function newCode(): string {
  const digits = `761${String(++lastCode).padStart(9, "0")}`;
  const sum = [...digits].reduce((total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3), 0);
  return digits + ((10 - (sum % 10)) % 10);
}

/** Saves what a package is without scanning it. */
export async function newProduct(ctx: MemberCtx, foodId: string, packageGrams: number | null, name = "Packung"): Promise<string> {
  const code = newCode();
  await db.insert(product).values({ householdId: ctx.householdId, code, name, foodId, packageGrams });
  return code;
}

/** Scans a package of this weight, and returns the ID with which it can be taken back. */
export async function scanPackage(ctx: MemberCtx, foodId: string, grams: number, opId: string = crypto.randomUUID()): Promise<string> {
  const isSame = and(eq(product.householdId, ctx.householdId), eq(product.foodId, foodId), eq(product.packageGrams, grams));
  const [known] = await db.select({ code: product.code }).from(product).where(isSame);
  const answer = await handleScan(ctx, { opId, barcode: known?.code ?? (await newProduct(ctx, foodId, grams)) });
  if (answer.result !== "booked") throw new Error(`The package is not booked: ${answer.result}`);
  return answer.scanId;
}

export const link = (ctx: MemberCtx, input: Partial<Parameters<typeof linkProduct>[1]> & Pick<Parameters<typeof linkProduct>[1], "food">) =>
  linkProduct(ctx, { opId: crypto.randomUUID(), barcode: newCode(), name: "Packung", grams: 500, ...input });
