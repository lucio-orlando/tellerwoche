import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getManagedGoals } from "@/server/people";
import { SettingsHeader } from "../settings-header";
import { GoalsForm } from "./goals-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.goals.title });

export default async function GoalsPage() {
  const ctx = await requireMember();
  const { t } = await getI18n();
  const { goals, isVisible } = await getManagedGoals(ctx, ctx.personId);
  return (
    <>
      <SettingsHeader title={t.goals.title} text={t.goals.text} />
      <GoalsForm personId={ctx.personId} goals={goals} isVisible={isVisible === true} />
    </>
  );
}
