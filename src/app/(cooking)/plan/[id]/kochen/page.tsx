import { notFound } from "next/navigation";
import { mondayOf, todayInZurich } from "@/domain/dates";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { Cooking } from "../../../cooking";
import { loadMealToCook } from "../../../load-dish";
import { startOf } from "../../../place";

export const generateMetadata = async () => ({ title: (await getI18n()).t.cooking.title });

type Props = { params: Promise<{ id: string }>; searchParams: Promise<unknown> };

export default async function CookMealPage({ params, searchParams }: Props) {
  const ctx = await requireMember();
  const loaded = await loadMealToCook(ctx, (await params).id, await getI18n());
  if (!loaded) notFound();
  const { meal, dish } = loaded;
  const isThisWeek = mondayOf(meal.date) === mondayOf(todayInZurich());
  const { place } = startOf(await searchParams, dish.steps.length);
  return <Cooking dish={dish} meal={meal} startPlace={place} leaveTo={isThisWeek ? "/" : `/?woche=${meal.date}`} />;
}
