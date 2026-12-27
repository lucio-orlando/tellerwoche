import { ConfirmationProvider } from "@/forms/confirmation";
import { PageOf } from "@/forms/page-of";
import { requireLogin } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getTwoFactor } from "@/server/two-factor";
import { PageHeader } from "@/ui/page-header";
import { SecondStep } from "./second-step";

export const generateMetadata = async () => ({ title: (await getI18n()).t.twoFactor.title });

/**
 * On a server, nobody gets into the app without a second step. Whoever has none yet lands here after the password,
 * see `requireMember`. Unlike the other pages here, it has a session, which the proxy renews.
 */
export default async function SecondStepPage() {
  const { ctx } = await requireLogin();
  const { t } = await getI18n();
  const { isOn, wasRemoved } = await getTwoFactor(ctx);
  const first = { title: t.secondStep.title, text: t.secondStep.text };
  const removed = { title: t.twoFactor.removed, text: t.twoFactor.removedText };
  return (
    <PageOf person={ctx.personId}>
      {isOn ? <PageHeader title={t.twoFactor.title} text={t.twoFactor.on} /> : <PageHeader {...(wasRemoved ? removed : first)} />}
      <ConfirmationProvider>
        <SecondStep isOn={isOn} />
      </ConfirmationProvider>
    </PageOf>
  );
}
