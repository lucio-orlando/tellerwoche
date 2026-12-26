import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { PageHeader } from "@/ui/page-header";
import { ScanList } from "./scan-list";

export const generateMetadata = async () => ({ title: (await getI18n()).t.scan.title });

export default async function ScanPage() {
  await requireMember();
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t.scan.title} />
      <ScanList />
    </>
  );
}
