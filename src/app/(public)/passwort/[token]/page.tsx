import { isResetLinkOpen } from "@/server/access-tokens";
import { getI18n } from "@/server/i18n";
import { PageHeader } from "@/ui/page-header";
import { DeadLink } from "../../dead-link";
import { ResetForm } from "./reset-form";

// Otherwise Next.js would keep the page, and with it the token, in its cache on disk.
export const dynamic = "force-dynamic";

export const generateMetadata = async () => ({ title: (await getI18n()).t.reset.title });

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { t } = await getI18n();
  if (!(await isResetLinkOpen(token))) return <DeadLink title={t.reset.title} />;
  return (
    <>
      <PageHeader title={t.reset.title} />
      <ResetForm token={token} />
    </>
  );
}
