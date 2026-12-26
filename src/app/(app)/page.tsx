import { redirect } from "next/navigation";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { needsWelcome } from "@/server/people";
import { dayAsked, loadWeekFor } from "./plan/load-week";
import { PlannerProvider } from "./plan/planner";
import { Week } from "./plan/week";

export const generateMetadata = async () => ({ title: (await getI18n()).t.navigation.week });

export default async function WeekPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  // Only here, so that a link to another page still leads there.
  if (await needsWelcome(ctx)) redirect("/willkommen");
  return (
    <PlannerProvider week={await loadWeekFor(ctx, dayAsked(await searchParams), await getI18n())}>
      <Week />
    </PlannerProvider>
  );
}
