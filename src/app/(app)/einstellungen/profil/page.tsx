import { cookies } from "next/headers";
import { PageOf } from "@/forms/page-of";
import { LOCALES } from "@/i18n/locale";
import { cookieName } from "@/server/cookies";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { listPeople } from "@/server/people";
import { SettingsHeader } from "../settings-header";
import { ProfileForm } from "./profile-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.profile.title });

export default async function ProfilePage() {
  const ctx = await requireMember();
  const { t } = await getI18n();
  const me = (await listPeople(ctx)).find(({ id }) => id === ctx.personId)!;
  // Whoever chose a language before signing in has it only in this browser. As the form saves the name and the language
  // together, it has to show that one, or a new name would end it.
  const cookie = (await cookies()).get(cookieName("locale"))?.value;
  const language = ctx.locale ?? LOCALES.find((one) => one === cookie) ?? null;
  return (
    <PageOf person={ctx.personId}>
      <SettingsHeader title={t.profile.title} />
      <ProfileForm name={me.name} locale={language} />
    </PageOf>
  );
}
