"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { answer, type FormState, text } from "@/forms/form-state";
import { expiredCookie, themeCookie } from "@/server/cookies";
import { requireMember } from "@/server/ctx";
import { THEMES } from "@/theme";

const input = z.enum(THEMES);

/** Changes how the app looks on this device, whoever uses it. */
export async function saveThemeAction(_previous: FormState, form: FormData): Promise<FormState> {
  await requireMember();
  return answer(async () => {
    const theme = input.parse(text(form, "theme"));
    // This also makes Next.js render the page again, with the choice written into it.
    (await cookies()).set(theme === "auto" ? expiredCookie("theme") : themeCookie(theme));
    return {};
  });
}
