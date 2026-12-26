import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { shopSection } from "@/db/schema/sections";
import { MAX_SECTION_NAME_LENGTH, type Section, SECTIONS } from "@/domain/food";
import { tidyLines } from "@/domain/tidy-lines";
import type { MemberCtx } from "./ctx";
import { ConflictError, ForbiddenError } from "./errors";
import type { Reader } from "./session";
import { lockList } from "./user-lock";

/** A section of the shop. `label` is what the household has typed, or null while it has the usual name. */
export type ShopSection = { section: Section; label: string | null };

const labelInput = z
  .string()
  .max(1000)
  .transform((typed) => tidyLines(typed).join(" ") || null)
  .pipe(z.string().max(MAX_SECTION_NAME_LENGTH).nullable());
const sectionsInput = z
  .array(z.object({ section: z.enum(SECTIONS), label: labelInput.nullable() }))
  .length(SECTIONS.length)
  .refine((sections) => new Set(sections.map(({ section }) => section)).size === SECTIONS.length);

/** All sections in the order in which the household walks through the shop. */
export async function getSections(ctx: MemberCtx, reader: Reader = db): Promise<ShopSection[]> {
  const own = await reader
    .select({ section: shopSection.section, label: shopSection.label })
    .from(shopSection)
    .where(eq(shopSection.householdId, ctx.householdId))
    .orderBy(asc(shopSection.position));
  // One that an update of the app has added comes last.
  const others = SECTIONS.filter((section) => !own.some((known) => known.section === section));
  return [...own, ...others.map((section) => ({ section, label: null }))];
}

/**
 * Renames and reorders the sections: `sections` holds all of them, in their new order. `seen` is what the
 * person has started from. If somebody else has changed that since, it is a `ConflictError`. Administrators only.
 */
export async function saveSections(ctx: MemberCtx, sections: ShopSection[], seen: ShopSection[]): Promise<void> {
  if (ctx.role !== "admin") throw new ForbiddenError();
  const wanted = sectionsInput.parse(sections);
  await db.transaction(async (tx) => {
    // The order is part of the shopping list, and there may be no rows to lock yet.
    await lockList(tx, ctx.householdId);
    const stored = await getSections(ctx, tx);
    // It is done already, and the answer to the first attempt was lost.
    if (isSame(stored, wanted)) return;
    if (!isSame(stored, seen)) throw new ConflictError();
    await tx.delete(shopSection).where(eq(shopSection.householdId, ctx.householdId));
    await tx.insert(shopSection).values(wanted.map((section, position) => ({ householdId: ctx.householdId, position, ...section })));
  });
}

const isSame = (stored: ShopSection[], other: ShopSection[]) =>
  stored.length === other.length &&
  stored.every(({ section, label }, place) => other[place]!.section === section && other[place]!.label === label);
