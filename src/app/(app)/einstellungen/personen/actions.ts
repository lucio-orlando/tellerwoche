"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { answer, type FormState, text } from "@/forms/form-state";
import { createInvitation, createResetLink, revokeInvitation } from "@/server/access-tokens";
import { requireMember } from "@/server/ctx";
import { removeLogin, setRole, turnOffTwoFactorFor } from "@/server/logins";
import { removePerson, savePerson } from "@/server/people";

// Every function called here checks for itself that the member is an administrator.

/** The new link is only ever in this answer. */
export type LinkState = FormState & { url?: string };

export async function addPersonAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const values = { name: text(form, "name") };
  let added = "";
  const result = await answer<FormState>(async () => {
    added = await savePerson(ctx, { ...values, newId: text(form, "newId") });
    return {};
  }, values);
  if (result.error) return result;
  redirect(`/einstellungen/personen/${added}`);
}

export async function inviteAction(_previous: LinkState, form: FormData): Promise<LinkState> {
  const ctx = await requireMember();
  return answer<LinkState>(async () => {
    const link = await createInvitation(ctx, { personId: text(form, "personId") || undefined });
    refresh();
    return link;
  });
}

export async function revokeInvitationAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await revokeInvitation(ctx, text(form, "id"));
    refresh();
    return { success: "invitationRevoked" };
  });
}

export async function resetLinkAction(_previous: LinkState, form: FormData): Promise<LinkState> {
  const ctx = await requireMember();
  return answer<LinkState>(() => createResetLink(ctx, text(form, "userId")));
}

export async function turnOffTwoFactorAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await turnOffTwoFactorFor(ctx, text(form, "userId"));
    return { success: "twoFactorOff" };
  });
}

export async function setRoleAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await setRole(ctx, text(form, "userId"), text(form, "role") === "admin" ? "admin" : "member");
    refresh();
    return { success: "saved" };
  });
}

export async function removeLoginAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const result = await answer<FormState>(async () => {
    await removeLogin(ctx, text(form, "userId"));
    return {};
  });
  if (result.error) return result;
  redirect("/einstellungen/personen?done=loginRemoved");
}

export async function removePersonAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const result = await answer<FormState>(async () => {
    await removePerson(ctx, text(form, "personId"));
    return {};
  });
  if (result.error) return result;
  redirect("/einstellungen/personen?done=personRemoved");
}
