import { z } from "zod";
import { todayInZurich } from "@/domain/dates";
import { DoneMessage } from "@/forms/done-message";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { placesOf } from "@/server/ranking";
import { nextDays } from "@/server/recipe-days";
import { Section } from "@/ui/section";
import { Around } from "./around";
import { Head } from "./head";
import { Ingredients } from "./ingredients";
import { Inside } from "./inside";
import { openRecipe } from "./open-recipe";
import { Steps } from "./steps";

type Params = { params: Promise<{ id: string }>; searchParams: Promise<unknown> };

export async function generateMetadata({ params }: Params) {
  return { title: (await openRecipe(await requireMember(), params)).title };
}

/** What was just completed elsewhere, see ./actions.ts. */
const query = z.object({ done: z.literal("recipeSaved").optional().catch(undefined) });

/**
 * One below the other on a phone. A wide screen has the ingredients beside the steps, and from `week` on the dish as well.
 * There, the last row takes what a short recipe leaves free beside the dish.
 */
const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-8 wide:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] week:grid-cols-[minmax(0,37fr)_minmax(17rem,26fr)_minmax(0,37fr)] week:grid-rows-[auto_auto_1fr]";
/** Nothing is above or below the head, unless a notice stands above the page. */
const TO_THE_EDGE = "first:-mt-edge week:-mb-edge";

export default async function RecipePage({ params, searchParams }: Params) {
  const ctx = await requireMember();
  const recipe = await openRecipe(ctx, params);
  const i18n = await getI18n();
  const { t } = i18n;
  const { done } = query.parse(await searchParams);
  const today = todayInZurich();
  const [days, places] = await Promise.all([nextDays(ctx, [recipe.id], today), placesOf(ctx, recipe.id)]);
  const day = days.get(recipe.id);
  return (
    <div className={`${COLUMNS} ${TO_THE_EDGE}`}>
      <Head recipe={recipe} day={day} today={today} i18n={i18n} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 week:pt-8">
        {done && <DoneMessage success={done} />}
        <Ingredients recipe={recipe} i18n={i18n} />
      </div>
      <div className="week:pt-8">
        <Section title={t.recipe.steps}>
          {recipe.steps.length > 0 ? <Steps steps={recipe.steps} /> : <p className="text-muted">{t.recipe.noSteps}</p>}
        </Section>
      </div>
      <div className="wide:col-span-full week:col-start-2">
        <Inside recipe={recipe} places={places} i18n={i18n} />
      </div>
      <div className="wide:col-span-full week:col-start-2 week:pb-8">
        <Around recipe={recipe} i18n={i18n} />
      </div>
    </div>
  );
}
