"use server";

import { refresh } from "next/cache";
import { answer, type FormState, text } from "@/forms/form-state";
import { requireMember } from "@/server/ctx";
import { endDevice, endOtherDevices } from "@/server/devices";

/** Ends one device, or all others if the form names none. */
export async function endDevicesAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    const id = text(form, "id");
    await (id ? endDevice(ctx, id) : endOtherDevices(ctx));
    refresh();
    return { success: id ? "deviceEnded" : "otherDevicesEnded" };
  });
}
