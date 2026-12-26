import { redirect } from "next/navigation";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { recipeToPlan } from "@/server/meal-choices";
import { needsWelcome } from "@/server/people";
import { dayAsked, loadWeekFor, recipeAsked } from "./plan/load-week";
import { PlannerProvider } from "./plan/planner";
import { Week } from "./plan/week";

export const generateMetadata = async () => ({ title: (await getI18n()).t.navigation.week });

export default async function WeekPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  // Only here, so that a link to another page still leads there.
  if (await needsWelcome(ctx)) redirect("/willkommen");
  const recipeId = recipeAsked(await searchParams);
  const asked = recipeId ? await recipeToPlan(ctx, recipeId) : null;
  // Without the recipe there is nothing to plan, and the address should not go on asking for it.
  if (recipeId && !asked) redirect("/");
  // Its page says what is in the way.
  if (asked === "notReady") redirect(`/rezepte/${recipeId}`);
  return (
    <PlannerProvider week={await loadWeekFor(ctx, asked?.date ?? dayAsked(await searchParams), await getI18n())} asked={asked}>
      <Week />
    </PlannerProvider>
  );
}
