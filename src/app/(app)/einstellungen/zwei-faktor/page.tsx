import { isOnServer } from "@/env";
import { PageOf } from "@/forms/page-of";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getTwoFactor } from "@/server/two-factor";
import { SettingsHeader } from "../settings-header";
import { TwoFactor } from "./two-factor";

export const generateMetadata = async () => ({ title: (await getI18n()).t.twoFactor.title });

export default async function TwoFactorPage() {
  const ctx = await requireMember();
  const { t } = await getI18n();
  const { isOn, recoveryCodesLeft } = await getTwoFactor(ctx);
  return (
    <PageOf person={ctx.personId}>
      <SettingsHeader title={t.twoFactor.title} text={isOn ? t.twoFactor.on : undefined} />
      <TwoFactor isOn={isOn} recoveryCodesLeft={recoveryCodesLeft} canTurnOff={!isOnServer()} />
    </PageOf>
  );
}
