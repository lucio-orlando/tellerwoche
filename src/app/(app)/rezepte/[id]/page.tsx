import { z } from "zod";
import { todayInZurich } from "@/domain/dates";
import { DoneMessage } from "@/forms/done-message";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { placesOf } from "@/server/ranking";
import { nextDays } from "@/server/recipe-days";
import { inOriginal } from "@/server/recipes";
import { Section } from "@/ui/section";
import { Around } from "./around";
import { Head } from "./head";
import { Ingredients } from "./ingredients";
import { Strengths, Values } from "./inside";
import { openRecipe } from "./open-recipe";
import { Steps } from "./steps";
import { TranslationNote } from "./translation-note";

type Params = { params: Promise<{ id: string }>; searchParams: Promise<unknown> };

export async function generateMetadata({ params }: Params) {
  return { title: (await openRecipe(await requireMember(), params)).shown.title.text };
}

const query = z.object({
  /** What was just completed elsewhere, see ./actions.ts. */
  done: z.literal("recipeSaved").optional().catch(undefined),
  /** The words of the recipe itself instead of their translation. */
  original: z.literal("1").optional().catch(undefined),
});

/** One below the other on a phone. From `week` on, the dish stands beside everything else. */
const PAGE = "grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-8 week:grid-cols-[minmax(0,37fr)_minmax(0,63fr)]";
/** A wide screen has the ingredients beside the steps. */
const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-8 wide:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] week:grid-cols-[minmax(17rem,26fr)_minmax(0,37fr)] week:py-8";
/** Nothing is above or below the head, unless a notice stands above the page. */
const TO_THE_EDGE = "first:-mt-edge week:-mb-edge";

export default async function RecipePage({ params, searchParams }: Params) {
  const ctx = await requireMember();
  const stored = await openRecipe(ctx, params);
  const i18n = await getI18n();
  const { t } = i18n;
  const { done, original } = query.parse(await searchParams);
  const recipe = original ? inOriginal(stored, ctx.language) : stored;
  const today = todayInZurich();
  const [days, places] = await Promise.all([nextDays(ctx, [recipe.id], today), placesOf(ctx, recipe.id)]);
  const day = days.get(recipe.id);
  return (
    <div className={`${PAGE} ${TO_THE_EDGE}`}>
      <Head recipe={recipe} day={day} today={today} i18n={i18n} />
      <div className={COLUMNS}>
        {done && (
          <div className="col-span-full">
            <DoneMessage success={done} />
          </div>
        )}
        {stored.shown.isTranslated && (
          <div className="col-span-full">
            <TranslationNote recipeId={recipe.id} isOriginal={original !== undefined} i18n={i18n} />
          </div>
        )}
        <Values recipe={recipe} i18n={i18n} />
        <Ingredients recipe={recipe} i18n={i18n} />
        <Section title={t.recipe.steps}>
          {recipe.steps.length > 0 ? <Steps steps={recipe.shown.steps} /> : <p className="text-muted">{t.recipe.noSteps}</p>}
        </Section>
        <Strengths recipe={recipe} places={places} i18n={i18n} />
        <div className="col-span-full week:order-1">
          <Around recipe={recipe} i18n={i18n} />
        </div>
      </div>
    </div>
  );
}
