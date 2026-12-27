import { Weight } from "lucide-react";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getManagedGoals } from "@/server/people";
import { List, ListRow } from "@/ui/list";
import { GoalsSections } from "../goals-sections";
import { SettingsHeader } from "../settings-header";

export const generateMetadata = async () => ({ title: (await getI18n()).t.goals.title });

export default async function GoalsPage() {
  const ctx = await requireMember();
  const { t } = await getI18n();
  const { goals, isVisible } = await getManagedGoals(ctx, ctx.personId);
  return (
    <>
      <SettingsHeader title={t.goals.title} />
      <div className="grid gap-10">
        <GoalsSections
          personId={ctx.personId}
          goals={goals}
          isVisible={isVisible === true}
          visibleLabel={t.goals.visible}
        />
        <List>
          <ListRow href="/einstellungen/gewicht" icon={Weight} title={t.weight.title} text={t.weight.onlyYou} />
        </List>
      </div>
    </>
  );
}
