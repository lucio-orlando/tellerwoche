import { CircleDashed } from "lucide-react";
import Link from "next/link";
import type { AtHome } from "@/domain/at-home";
import { type Category, isStrength, limitOf, type Ranked } from "@/domain/strengths";
import { fill } from "@/i18n/format";
import type { ServerI18n } from "@/server/i18n";
import type { RecipeView } from "@/server/recipes";
import { DishPlate } from "@/ui/dish-plate";
import { ListHeading } from "@/ui/list-heading";
import { atHomeText } from "./at-home-text";
import { Doubts } from "./nutrition";
import { type Plan, PlannedTag } from "./planned-tag";
import { amountText, detailText, gapText, limitText } from "./ranking-texts";

type RecipeRankingProps = {
  category: Category;
  places: Ranked<RecipeView>[];
  /** The highest value of all recipes, also of those that nobody looks for, so that a bar keeps its length. */
  highest: number;
  /** What is there and what is missing, if somebody has asked for that. */
  atHome: Map<string, AtHome> | null;
  plan: Plan;
  i18n: ServerI18n;
};

/**
 * Place, plate, name with the bar below it, and value. A wide screen has the bars in a column of their own. The rows share
 * these columns, so each is as wide as its widest content. A very small phone goes without the plates, and with large letters
 * the value stands below as well.
 */
const COLUMNS =
  "grid grid-cols-[auto_auto_minmax(0,1fr)_auto] @max-[20rem]:grid-cols-[auto_minmax(0,1fr)_auto] @max-[16rem]:grid-cols-[auto_minmax(0,1fr)] gap-x-3 wide:grid-cols-[auto_auto_minmax(11rem,19rem)_minmax(0,1fr)_auto] wide:gap-x-5";
const ROW = "col-span-full grid grid-cols-subgrid";

const percent = (share: number) => `${100 * share}%`;

/** The recipes with the best value first, and a bar for each. Ink is for what is much of something good, everything else is pale. */
export function RecipeRanking({ category, places, highest, atHome, plan, i18n }: RecipeRankingProps) {
  const limit = limitOf(category);
  // The mark stands in the middle, or further to the left if a value is more than twice as high.
  const full = Math.max(highest, 2 * (limit ?? 0), 1);
  const mark = limit !== null && percent(limit / full);
  return (
    <div className="@container max-w-344">
      <div className={`-mx-4 wide:-mx-5 ${COLUMNS}`}>
        {mark && (
          <p className={`${ROW} px-4 pb-1 text-sm font-semibold wide:px-5`}>
            <span className="col-span-full flex items-stretch wide:col-start-4 wide:col-end-5 wide:contain-inline-size">
              <svg data-mark width={mark} height="1" className="h-auto shrink-0 border-r-2 border-ink max-wide:hidden" aria-hidden="true" />
              <span className="wide:pl-2.5 wide:whitespace-nowrap">{limitText(category, i18n)}</span>
            </span>
          </p>
        )}
        <ol className={ROW}>
          {places.map((entry) => (
            <Row key={entry.item.id} category={category} entry={entry} full={full} mark={mark} atHome={atHome?.get(entry.item.id)} plan={plan} i18n={i18n} />
          ))}
        </ol>
      </div>
    </div>
  );
}

type RowProps = Pick<RecipeRankingProps, "category" | "plan" | "i18n"> & {
  entry: Ranked<RecipeView>;
  full: number;
  mark: string | false;
  atHome: AtHome | undefined;
};

function Row({ category, entry: { item, value, place }, full, mark, atHome, plan: { today, days }, i18n }: RowProps) {
  const { id, shown: { title }, imageId, uncertain, measures } = item;
  const { t } = i18n;
  const day = days.get(id);
  const isStrong = isStrength(category, measures[category]);
  const { summary, gaps } = atHome ? atHomeText(atHome, i18n) : { summary: null, gaps: "" };
  const detail = detailText(category, measures, i18n);
  return (
    <li className={ROW}>
      <Link href={`/rezepte/${id}`} className={`${ROW} items-center rounded-field px-4 py-2.5 -outline-offset-4 hover:bg-quiet wide:px-5 wide:py-2`}>
        <span className="text-center text-lg font-extrabold tabular-nums wide:text-xl">
          <span className="sr-only">{fill(t.ranking.place, { place })}</span>
          <span aria-hidden="true">{place}</span>
        </span>
        <DishPlate imageId={imageId} title={title.text} className="size-14 @max-[20rem]:hidden wide:size-17" isSmall />
        <span className="grid min-w-0 gap-1.5 wide:contents">
          <span className="grid min-w-0 gap-0.5">
            <span className="wide:text-row">
              <span lang={title.lang} className="mr-2 font-semibold hyphens-auto">{title.text}</span>
              {day && <PlannedTag day={day} today={today} i18n={i18n} />}
            </span>
            {summary && <span className="text-sm font-semibold">{summary}</span>}
            {gaps && <span className="text-sm text-muted">{gaps}</span>}
            <Doubts missing={0} uncertain={uncertain} i18n={i18n} />
          </span>
          <span className="relative block h-2.5 wide:h-6">
            {mark && <svg width={mark} height="100%" className="absolute inset-y-0 left-0 border-r-2 border-ink max-wide:hidden" aria-hidden="true" />}
            <svg
              data-bar
              width={percent(value / full)}
              height="100%"
              className={`relative block rounded-full wide:rounded-l-none ${isStrong ? "bg-ink forced-colors:bg-[CanvasText]" : "bg-[color-mix(in_srgb,var(--ink)_26%,var(--ground))] forced-colors:bg-[GrayText]"}`}
              aria-hidden="true"
            />
          </span>
        </span>
        <span className="grid justify-items-end text-right whitespace-nowrap tabular-nums @max-[16rem]:col-start-2 @max-[16rem]:justify-items-start">
          <span className="text-row font-extrabold wide:text-lg">{amountText(category, value, i18n)}</span>
          {detail && <span className="text-sm text-muted">{detail}</span>}
        </span>
      </Link>
    </li>
  );
}

/** Which recipes have no place, and what each of them lacks. */
export function WithoutPlace({ category, recipes, i18n }: { category: Category; recipes: RecipeView[]; i18n: ServerI18n }) {
  const { t } = i18n;
  const heading = "without-place";
  return (
    <section aria-labelledby={heading}>
      <ListHeading id={heading}>{t.ranking.leftOut}</ListHeading>
      <ul>
        {recipes.map(({ id, shown: { title }, measures }) => (
          <li key={id}>
            <Link href={`/rezepte/${id}`} className="group flex min-h-11 items-center gap-2.5 rounded-field py-1.5">
              <CircleDashed className="size-5 shrink-0 text-muted" aria-hidden="true" />
              <span className="min-w-0">
                <span lang={title.lang} className="mr-1 font-semibold hyphens-auto group-hover:underline">{title.text}</span>{" "}
                <span className="text-sm text-muted">{gapText(measures[category], i18n)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
