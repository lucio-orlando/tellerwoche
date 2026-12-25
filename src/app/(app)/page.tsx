import { redirect } from "next/navigation";
import { formatDate } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { householdName } from "@/server/household";
import { getI18n } from "@/server/i18n";
import { needsWelcome } from "@/server/people";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { PageHeader } from "@/ui/page-header";

export default async function HomePage() {
  const ctx = await requireMember();
  // Only here, so that a link to another page still leads there.
  if (await needsWelcome(ctx)) redirect("/willkommen");
  const { t, locale } = await getI18n();
  return (
    <>
      <PageHeader
        title={await householdName(ctx)}
        text={formatDate(new Date(), locale, { weekday: "long", day: "numeric", month: "long" })}
      />
      <Card>
        <EmptyState title={t.home.emptyTitle} text={t.home.emptyText} />
      </Card>
    </>
  );
}
