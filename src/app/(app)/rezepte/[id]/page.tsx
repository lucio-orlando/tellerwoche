import { z } from "zod";
import { todayInZurich } from "@/domain/dates";
import { DoneMessage } from "@/forms/done-message";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { nextDays } from "@/server/recipe-days";
import { ListHeading } from "@/ui/list-heading";
import { Section } from "@/ui/section";
import { Nutrition } from "../nutrition";
import { Around } from "./around";
import { Head } from "./head";
import { Ingredients } from "./ingredients";
import { openRecipe } from "./open-recipe";
import { Steps } from "./steps";

type Params = { params: Promise<{ id: string }>; searchParams: Promise<unknown> };

export async function generateMetadata({ params }: Params) {
  return { title: (await openRecipe(await requireMember(), params)).title };
}

/** What was just completed elsewhere, see ./actions.ts. */
const query = z.object({ done: z.literal("recipeSaved").optional().catch(undefined) });

/** One below the other on a phone. A wide screen has the ingredients beside the steps, and from `week` on the dish as well. */
const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-8 wide:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] week:grid-cols-[minmax(0,37fr)_minmax(17rem,26fr)_minmax(0,37fr)]";
/** Nothing is above or below the head, unless a notice stands above the page. */
const TO_THE_EDGE = "first:-mt-[max(1.5rem,env(safe-area-inset-top))] wide:first:-mt-6.5 week:-mb-10";

export default async function RecipePage({ params, searchParams }: Params) {
  const ctx = await requireMember();
  const recipe = await openRecipe(ctx, params);
  const i18n = await getI18n();
  const { t } = i18n;
  const { done } = query.parse(await searchParams);
  const today = todayInZurich();
  const day = (await nextDays(ctx, [recipe.id], today)).get(recipe.id);
  return (
    <div className={`${COLUMNS} ${TO_THE_EDGE}`}>
      <Head recipe={recipe} day={day} today={today} i18n={i18n} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 week:py-8">
        {done && <DoneMessage success={done} />}
        <section className="week:order-last">
          <ListHeading>{recipe.perServing ? t.nutrition.perServing : t.nutrition.wholeRecipe}</ListHeading>
          <Nutrition recipe={recipe} i18n={i18n} />
          {!recipe.perServing && <p className="mt-3 text-muted">{t.nutrition.needsServings}</p>}
        </section>
        <Ingredients recipe={recipe} i18n={i18n} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 week:py-8">
        <Section title={t.recipe.steps}>
          {recipe.steps.length > 0 ? <Steps steps={recipe.steps} /> : <p className="text-muted">{t.recipe.noSteps}</p>}
        </Section>
        <Around recipe={recipe} i18n={i18n} />
      </div>
    </div>
  );
}
