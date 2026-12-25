import { formatDate } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { householdName } from "@/server/household";
import { getI18n } from "@/server/i18n";
import { Button } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { PageHeader } from "@/ui/page-header";
import { signOutAction } from "./actions";

export default async function HomePage() {
  const ctx = await requireMember();
  const { t, locale } = await getI18n();
  return (
    <>
      <PageHeader
        title={await householdName(ctx)}
        text={formatDate(new Date(), locale, { weekday: "long", day: "numeric", month: "long" })}
        action={
          <form action={signOutAction}>
            <Button type="submit" variant="secondary">
              {t.actions.signOut}
            </Button>
          </form>
        }
      />
      <Card>
        <EmptyState title={t.home.emptyTitle} text={t.home.emptyText} />
      </Card>
    </>
  );
}
