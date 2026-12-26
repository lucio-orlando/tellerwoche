import { z } from "zod";
import { startOfNextMonth } from "@/domain/dates";
import { fill, formatDate } from "@/i18n/format";
import { getAi } from "@/server/ai/provider";
import { requireMember } from "@/server/ctx";
import { getFoods } from "@/server/foods";
import { getI18n } from "@/server/i18n";
import { PageHeader } from "@/ui/page-header";
import { toOption } from "../../food-option";
import { Nutrition } from "../../nutrition";
import { openRecipe } from "../open-recipe";
import { Notice } from "./notice";
import { Review } from "./review";

export const generateMetadata = async () => ({ title: (await getI18n()).t.review.title });

/** How the import went, see ../../neu/actions.ts. */
const query = z.object({
  ai: z.enum(["failed", "day", "month"]).optional().catch(undefined),
  cut: z.literal("1").optional().catch(undefined),
});

const PROBLEMS = { failed: "aiFailed", day: "aiDay", month: "aiMonth" } as const;

type PageProps = { params: Promise<{ id: string }>; searchParams: Promise<unknown> };

export default async function ReviewPage({ params, searchParams }: PageProps) {
  const ctx = await requireMember();
  const recipe = await openRecipe(ctx, params);
  const i18n = await getI18n();
  const { t, locale } = i18n;
  const { ai, cut } = query.parse(await searchParams);
  const foods = await getFoods(ctx, recipe.ingredients.flatMap(({ foodId }) => foodId ?? []));
  const isUnread = recipe.ingredients.some((line) => line.isUnread);
  const hasAi = getAi(ctx) !== null;
  const date = formatDate(startOfNextMonth(new Date()), locale, { day: "numeric", month: "long" });
  const problem = isUnread && (hasAi ? ai && fill(t.errors[PROBLEMS[ai]], { date }) : t.review.aiOff);
  return (
    <>
      <PageHeader title={t.review.title} text={recipe.title} back={{ href: `/rezepte/${recipe.id}`, label: t.review.back }} />
      <Review
        recipe={recipe}
        foods={[...foods.values()].map(toOption)}
        notice={
          (problem || cut || (isUnread && hasAi)) && (
            <Notice recipeId={recipe.id} texts={[cut && t.review.isCut, problem].flatMap((text) => text || [])} canRetry={isUnread && hasAi} />
          )
        }
        nutrition={
          <Nutrition total={recipe.perServing ?? recipe.total} uncertain={recipe.uncertain} i18n={i18n} />
        }
      />
    </>
  );
}
