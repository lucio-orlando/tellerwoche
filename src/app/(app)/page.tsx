import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { getI18n } from "@/server/i18n";
import { requireMember } from "@/server/ctx";
import { signOutAction } from "./actions";

export default async function HomePage() {
  const { householdId } = await requireMember();
  const { t } = await getI18n();
  const [home] = await db.select({ name: household.name }).from(household).where(eq(household.id, householdId));
  return (
    <main className="narrow">
      <h1>{home?.name}</h1>
      <form action={signOutAction}>
        <button type="submit">{t.actions.signOut}</button>
      </form>
    </main>
  );
}
