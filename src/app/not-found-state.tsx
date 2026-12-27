import Link from "next/link";
import { getI18n } from "@/server/i18n";
import { buttonClass } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";

export async function NotFoundState() {
  const { t } = await getI18n();
  return (
    <EmptyState heading="h1" title={t.notFound.title} text={t.notFound.text}>
      <Link href="/" className={buttonClass()}>
        {t.notFound.home}
      </Link>
    </EmptyState>
  );
}
