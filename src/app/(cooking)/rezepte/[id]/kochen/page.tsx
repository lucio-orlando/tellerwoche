import { notFound } from "next/navigation";
import { cache } from "react";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { Cooking } from "../../../cooking";
import { loadDish, titleOf } from "../../../load-dish";
import { startOf } from "../../../start-of";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<unknown> };

/** Once for the title and the page. */
const load = cache(async (id: string) => loadDish(await requireMember(), id));

export async function generateMetadata({ params }: Props) {
  return { title: titleOf(await load((await params).id), await getI18n()) };
}

export default async function CookRecipePage({ params, searchParams }: Props) {
  const dish = await load((await params).id);
  if (!dish) notFound();
  const { place, servings } = startOf(await searchParams);
  return <Cooking dish={dish} startPlace={place} startServings={servings} leaveTo={`/rezepte/${dish.recipeId}`} />;
}
