import { notFound } from "next/navigation";
import { cache } from "react";
import { mondayOf, todayInZurich } from "@/domain/dates";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { Cooking } from "../../../cooking";
import { loadMealToCook, titleOf } from "../../../load-dish";
import { startOf } from "../../../start-of";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<unknown> };

/** Once for the title and the page. */
const load = cache(async (id: string) => loadMealToCook(await requireMember(), id, await getI18n()));

export async function generateMetadata({ params }: Props) {
  return { title: titleOf((await load((await params).id))?.dish, await getI18n()) };
}

export default async function CookMealPage({ params, searchParams }: Props) {
  const loaded = await load((await params).id);
  if (!loaded) notFound();
  const { meal, dish } = loaded;
  const isThisWeek = mondayOf(meal.date) === mondayOf(todayInZurich());
  const { place } = startOf(await searchParams);
  return <Cooking dish={dish} meal={meal} startPlace={place} leaveTo={isThisWeek ? "/" : `/?woche=${meal.date}`} />;
}
