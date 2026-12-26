import Link from "next/link";
import { getI18n } from "@/server/i18n";
import { buttonClass } from "@/ui/button";
import { PageHeader } from "@/ui/page-header";

/** In place of the form, so that nobody fills it in for nothing. It does not say what is wrong with the link. */
export async function DeadLink({ title }: { title: string }) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={title} text={t.errors.invalidLink} />
      <Link href="/login" className={buttonClass()}>
        {t.actions.toLogin}
      </Link>
    </>
  );
}
