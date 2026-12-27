import { ScanBarcode } from "lucide-react";
import Link from "next/link";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getPantry } from "@/server/pantry";
import { buttonClass } from "@/ui/button";
import { PageHeader } from "@/ui/page-header";
import { Pantry } from "./pantry";

export const generateMetadata = async () => ({ title: (await getI18n()).t.stock.title });

export default async function PantryPage() {
  const ctx = await requireMember();
  const { t } = await getI18n();
  const now = new Date();
  return (
    <>
      <PageHeader
        title={t.stock.title}
        isPlace
        action={
          <Link href="/scannen" className={buttonClass()}>
            <ScanBarcode className="size-5" aria-hidden="true" />
            {t.scan.title}
          </Link>
        }
      />
      <Pantry foods={await getPantry(ctx, now)} readAt={now.toISOString()} />
    </>
  );
}
