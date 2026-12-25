"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { t } from "@/messages/de-CH";
import { InvalidTokenError } from "@/server/access-tokens";
import { acceptInvitation, completeSetup, resetPassword } from "@/server/accounts";
import { type Client, clientOf } from "@/server/client";
import { limitClient } from "@/server/rate-limit";
import { type FormState, messageFor, text } from "./form-state";

export async function setupAction(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { householdName: text(form, "householdName"), name: text(form, "name"), email: text(form, "email") };
  return submit("setup", values, async () => {
    await completeSetup({ ...values, setupToken: text(form, "setupToken"), password: text(form, "password") });
  });
}

export async function acceptInvitationAction(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { name: text(form, "name"), email: text(form, "email") };
  return submit("invitation", values, (client) =>
    acceptInvitation({ ...values, token: text(form, "token"), password: text(form, "password") }, client),
  );
}

export async function resetPasswordAction(_previous: FormState, form: FormData): Promise<FormState> {
  return submit("reset", {}, (client) =>
    resetPassword({ token: text(form, "token"), password: text(form, "password") }, client),
  );
}

async function submit(
  action: "setup" | "invitation" | "reset",
  values: Record<string, string>,
  work: (client: Client) => Promise<void>,
): Promise<FormState> {
  try {
    const client = clientOf(await headers());
    await limitClient(action, client);
    await work(client);
  } catch (error) {
    const wrongSetupToken = action === "setup" && error instanceof InvalidTokenError;
    return { message: wrongSetupToken ? t.errors.invalidSetupToken : messageFor(error), values };
  }
  redirect("/login");
}
