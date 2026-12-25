import { fill } from "@/i18n/format";
import { invitedName } from "@/server/access-tokens";
import { getI18n } from "@/server/i18n";
import { PageHeader } from "@/ui/page-header";
import { InvitationForm } from "./invitation-form";

// Otherwise Next.js would keep the page, and with it the token, in its cache on disk.
export const dynamic = "force-dynamic";

export const generateMetadata = async () => ({ title: (await getI18n()).t.invitation.title });

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { t } = await getI18n();
  const name = await invitedName(token);
  return (
    <>
      <PageHeader title={t.invitation.title} text={name ? fill(t.invitation.forPerson, { name }) : undefined} />
      <InvitationForm token={token} name={name ?? ""} />
    </>
  );
}
