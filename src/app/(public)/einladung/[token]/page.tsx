import { getI18n } from "@/server/i18n";
import { InvitationForm } from "./invitation-form";

// Otherwise Next.js would keep the page, and with it the token, in its cache on disk.
export const dynamic = "force-dynamic";

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { t } = await getI18n();
  return (
    <>
      <h1>{t.invitation.title}</h1>
      <InvitationForm token={(await params).token} />
    </>
  );
}
