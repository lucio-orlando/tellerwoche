import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import type { Locale } from "@/i18n/locale";
import type { MemberCtx } from "./ctx";

/** Stores the language on the login. With null, it follows the browser. */
export async function saveLocale(ctx: MemberCtx, locale: Locale | null): Promise<void> {
  await db.update(user).set({ locale }).where(eq(user.id, ctx.userId));
}
