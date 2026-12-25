import { getI18n } from "@/server/i18n";
import { PageHeader } from "@/ui/page-header";
import { ResetForm } from "./reset-form";

// Otherwise Next.js would keep the page, and with it the token, in its cache on disk.
export const dynamic = "force-dynamic";

export const generateMetadata = async () => ({ title: (await getI18n()).t.reset.title });

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t.reset.title} />
      <ResetForm token={(await params).token} />
    </>
  );
}
