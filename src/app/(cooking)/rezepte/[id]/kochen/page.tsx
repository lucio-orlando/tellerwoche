import { notFound } from "next/navigation";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { Cooking } from "../../../cooking";
import { loadDish } from "../../../load-dish";
import { startOf } from "../../../place";

export const generateMetadata = async () => ({ title: (await getI18n()).t.cooking.title });

type Props = { params: Promise<{ id: string }>; searchParams: Promise<unknown> };

export default async function CookRecipePage({ params, searchParams }: Props) {
  const dish = await loadDish(await requireMember(), (await params).id);
  if (!dish) notFound();
  const { place, servings } = startOf(await searchParams, dish.steps.length);
  return <Cooking dish={dish} startPlace={place} startServings={servings} leaveTo={`/rezepte/${dish.recipeId}`} />;
}
