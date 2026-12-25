import { getI18n } from "@/server/i18n";
import { ResetForm } from "./reset-form";

// Otherwise Next.js would keep the page, and with it the token, in its cache on disk.
export const dynamic = "force-dynamic";

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { t } = await getI18n();
  return (
    <>
      <h1>{t.reset.title}</h1>
      <ResetForm token={(await params).token} />
    </>
  );
}
