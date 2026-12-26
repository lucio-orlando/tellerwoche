import { todayInZurich } from "@/domain/dates";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getWeights } from "@/server/weights";
import { SettingsHeader } from "../settings-header";
import { Weights } from "./weights";

export const generateMetadata = async () => ({ title: (await getI18n()).t.weight.title });

export default async function WeightPage() {
  const ctx = await requireMember();
  const { t } = await getI18n();
  return (
    <>
      <SettingsHeader title={t.weight.title} />
      {/* Whoever signs in next starts with an empty page. */}
      <Weights key={ctx.personId} personId={ctx.personId} weighings={await getWeights(ctx)} today={todayInZurich()} />
    </>
  );
}
