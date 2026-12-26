import { PageOf } from "@/forms/page-of";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { Card } from "@/ui/card";
import { SettingsHeader } from "../settings-header";
import { PasswordForm } from "./password-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.password.title });

export default async function PasswordPage() {
  const { role, personId } = await requireMember();
  const { t } = await getI18n();
  // Only administrators can have created links.
  const text = role === "admin" ? `${t.password.text} ${t.password.links}` : t.password.text;
  return (
    <PageOf person={personId}>
      <SettingsHeader title={t.password.title} text={text} />
      <Card>
        <PasswordForm />
      </Card>
    </PageOf>
  );
}
