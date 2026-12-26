"use server";

import { refresh } from "next/cache";
import { answerForPage } from "@/forms/answer-for-page";
import { type FormState, text } from "@/forms/form-state";
import { endDevice, endOtherDevices } from "@/server/devices";

/** Ends one device, or all others if the form names none. */
export async function endDevicesAction(_previous: FormState, form: FormData): Promise<FormState> {
  return answerForPage(form, async (ctx) => {
    const id = text(form, "id");
    await (id ? endDevice(ctx, id) : endOtherDevices(ctx));
    refresh();
    return { success: id ? "deviceEnded" : "otherDevicesEnded" };
  });
}
