import Link from "next/link";
import { getI18n } from "@/server/i18n";
import { buttonClass } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";

export default async function NotFound() {
  const { t } = await getI18n();
  return (
    <main className="grid min-h-dvh place-content-center">
      <EmptyState heading="h1" title={t.notFound.title} text={t.notFound.text}>
        <Link href="/" className={buttonClass()}>
          {t.notFound.home}
        </Link>
      </EmptyState>
    </main>
  );
}
