import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getOwnFoods } from "@/server/own-foods";
import { SettingsHeader } from "../settings-header";
import { OwnFoods } from "./own-foods";

export const generateMetadata = async () => ({ title: (await getI18n()).t.ownFoods.title });

/** What the household has typed in itself, to set it right. */
export default async function OwnFoodsPage() {
  const ctx = await requireMember();
  const { t } = await getI18n();
  return (
    <>
      <SettingsHeader title={t.ownFoods.title} text={t.ownFoods.text} />
      <OwnFoods foods={await getOwnFoods(ctx)} />
    </>
  );
}
