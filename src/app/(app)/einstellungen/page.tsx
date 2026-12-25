import { History, KeyRound, MonitorSmartphone, ShieldCheck, Target, User, Users } from "lucide-react";
import type { ReactNode } from "react";
import { z } from "zod";
import { DoneMessage } from "@/forms/done-message";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getTwoFactor } from "@/server/two-factor";
import { Button } from "@/ui/button";
import { List, ListRow } from "@/ui/list";
import { PageHeader } from "@/ui/page-header";
import { signOutAction } from "../actions";

export const generateMetadata = async () => ({ title: (await getI18n()).t.settings.title });

/** What was just completed elsewhere, see zwei-faktor/actions.ts. */
const query = z.object({ done: z.literal("twoFactorOff").optional().catch(undefined) });

export default async function SettingsPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  const { t } = await getI18n();
  const twoFactor = await getTwoFactor(ctx);
  const { done } = query.parse(await searchParams);
  return (
    <>
      <PageHeader title={t.settings.title} />
      <div className="grid gap-6">
        {done && <DoneMessage success={done} />}
        <Group title={t.settings.you}>
          <ListRow href="/einstellungen/ziele" icon={Target} title={t.goals.title} />
          <ListRow href="/einstellungen/profil" icon={User} title={t.profile.title} />
        </Group>
        <Group title={t.settings.household}>
          <ListRow href="/einstellungen/personen" icon={Users} title={t.people.title} />
        </Group>
        <Group title={t.settings.security}>
          <ListRow
            href="/einstellungen/zwei-faktor"
            icon={ShieldCheck}
            title={t.twoFactor.title}
            text={twoFactor.isOn ? t.twoFactor.on : t.twoFactor.off}
          />
          <ListRow href="/einstellungen/passwort" icon={KeyRound} title={t.password.title} />
          <ListRow href="/einstellungen/geraete" icon={MonitorSmartphone} title={t.devices.title} />
          <ListRow href="/einstellungen/aktivitaet" icon={History} title={t.activity.title} />
        </Group>
        <form action={signOutAction} className="grid">
          <Button type="submit" variant="secondary">
            {t.actions.signOut}
          </Button>
        </form>
      </div>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-base">{title}</h2>
      <List>{children}</List>
    </section>
  );
}
