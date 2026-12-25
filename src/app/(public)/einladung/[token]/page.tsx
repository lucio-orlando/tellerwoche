import { t } from "@/messages/de-CH";
import { InvitationForm } from "./invitation-form";

// Otherwise Next.js would keep the page, and with it the token, in its cache on disk.
export const dynamic = "force-dynamic";

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <>
      <h1>{t.invitation.title}</h1>
      <InvitationForm token={(await params).token} />
    </>
  );
}
