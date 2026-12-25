import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { formatDate } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { Button } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { PageHeader } from "@/ui/page-header";
import { signOutAction } from "./actions";

export default async function HomePage() {
  const { householdId } = await requireMember();
  const { t, locale } = await getI18n();
  const [home] = await db.select({ name: household.name }).from(household).where(eq(household.id, householdId));
  return (
    <>
      <PageHeader
        title={home!.name}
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
