"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { localeCookie } from "@/server/cookies";
import { currentMember } from "@/server/ctx";
import { saveLocale } from "@/server/profile";
import { LOCALES } from "./locale";

const input = z.object({ locale: z.enum(LOCALES) });

/** Changes the language in this browser, and for signed-in people also on their login. */
export async function setLocaleAction(form: FormData): Promise<void> {
  const parsed = input.safeParse(Object.fromEntries(form));
  if (!parsed.success) return;
  const { locale } = parsed.data;
  (await cookies()).set(localeCookie(locale));
  const member = await currentMember();
  if (member) await saveLocale(member, locale);
}
