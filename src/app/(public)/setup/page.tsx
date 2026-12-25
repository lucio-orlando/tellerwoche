import Link from "next/link";
import { isSetupOpen } from "@/server/accounts";
import { getI18n } from "@/server/i18n";
import { buttonClass } from "@/ui/button";
import { PageHeader } from "@/ui/page-header";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export const generateMetadata = async () => ({ title: (await getI18n()).t.setup.title });

export default async function SetupPage() {
  const { t } = await getI18n();
  if (await isSetupOpen()) {
    return (
      <>
        <PageHeader title={t.setup.title} />
        <SetupForm />
      </>
    );
  }
  return (
    <>
      <PageHeader title={t.setup.title} text={t.errors.setupClosed} />
      <Link href="/login" className={buttonClass()}>
        {t.actions.toLogin}
      </Link>
    </>
  );
}
