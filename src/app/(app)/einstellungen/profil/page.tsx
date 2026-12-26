import { PageOf } from "@/forms/page-of";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { listPeople } from "@/server/people";
import { Card } from "@/ui/card";
import { NameForm } from "../name-form";
import { SettingsHeader } from "../settings-header";
import { LanguageForm } from "./language-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.profile.title });

export default async function ProfilePage() {
  const ctx = await requireMember();
  const { t } = await getI18n();
  const me = (await listPeople(ctx)).find(({ id }) => id === ctx.personId)!;
  return (
    <PageOf person={ctx.personId}>
      <SettingsHeader title={t.profile.title} />
      <div className="grid gap-6">
        <Card>
          <NameForm personId={me.id} name={me.name} hint={t.profile.nameHint} />
        </Card>
        <Card>
          <LanguageForm stored={ctx.locale} />
        </Card>
      </div>
    </PageOf>
  );
}
