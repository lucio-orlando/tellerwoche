import { redirect } from "next/navigation";
import { z } from "zod";
import { mondayOf, todayInZurich } from "@/domain/dates";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { dayWithin } from "@/server/meal-input";
import { needsWelcome } from "@/server/people";
import { loadWeek } from "./plan/load-week";
import { PlannerProvider } from "./plan/planner";
import { Week } from "./plan/week";

export const generateMetadata = async () => ({ title: (await getI18n()).t.navigation.week });

/** Any day of the week will do. Anything else shows the current one. */
const query = z.object({ woche: dayWithin(20 * 366).optional().catch(undefined) });

export default async function WeekPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  // Only here, so that a link to another page still leads there.
  if (await needsWelcome(ctx)) redirect("/willkommen");
  const today = todayInZurich();
  const { woche: day = today } = query.parse(await searchParams);
  const week = await loadWeek(ctx, day, today, await getI18n());
  return (
    <PlannerProvider week={week}>
      <Week key={mondayOf(day)} week={week} />
    </PlannerProvider>
  );
}
