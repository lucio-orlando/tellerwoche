import { fill } from "@/i18n/format";
import { openInvitation } from "@/server/access-tokens";
import { getI18n } from "@/server/i18n";
import { PageHeader } from "@/ui/page-header";
import { DeadLink } from "../../dead-link";
import { InvitationForm } from "./invitation-form";

// Otherwise Next.js would keep the page, and with it the token, in its cache on disk.
export const dynamic = "force-dynamic";

export const generateMetadata = async () => ({ title: (await getI18n()).t.invitation.title });

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { t } = await getI18n();
  const invitation = await openInvitation(token);
  if (!invitation) return <DeadLink title={t.invitation.title} />;
  const { name } = invitation;
  return (
    <>
      <PageHeader title={t.invitation.title} text={[t.invitation.about, name && fill(t.invitation.forPerson, { name })].filter(Boolean).join(" ")} />
      <InvitationForm token={token} name={name ?? ""} />
    </>
  );
}
