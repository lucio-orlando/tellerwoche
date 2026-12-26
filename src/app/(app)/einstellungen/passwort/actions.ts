"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { answerForPage } from "@/forms/answer-for-page";
import { type FormState, text } from "@/forms/form-state";
import { changePassword, dismissResetNotice } from "@/server/accounts";
import { cookieName, deviceCookie } from "@/server/cookies";
import { dismissPasswordNotice } from "@/server/password-notice";

export async function changePasswordAction(_previous: FormState, form: FormData): Promise<FormState> {
  return answerForPage(form, async (ctx) => {
    const jar = await cookies();
    const devices = jar.get(cookieName("known_device"))?.value;
    jar.set(deviceCookie(await changePassword(ctx, { password: text(form, "password") }, devices)));
    // It also ends the notices about a reset and about somebody who knows the old one.
    refresh();
    return { success: "passwordChanged" };
  });
}

export async function dismissPasswordNoticeAction(_previous: FormState, form: FormData): Promise<FormState> {
  return answerForPage(form, async (ctx) => {
    await dismissPasswordNotice(ctx);
    refresh();
    return {};
  });
}

export async function dismissResetNoticeAction(_previous: FormState, form: FormData): Promise<FormState> {
  return answerForPage(form, async (ctx) => {
    await dismissResetNotice(ctx);
    refresh();
    return {};
  });
}
