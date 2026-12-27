"use client";

import { Check, ScanBarcode } from "lucide-react";
import Link from "next/link";
import { todayInZurich } from "@/domain/dates";
import { isPossibleEnd, suggestedEnd } from "@/domain/list-days";
import type { FormState } from "@/forms/form-state";
import { LateNote } from "@/forms/late-note";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { fill, listParts, plural } from "@/i18n/format";
import type { ListMeal, ListView } from "@/server/shopping";
import { buttonClass } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { FilledText } from "@/ui/filled-text";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { Plate } from "@/ui/plate";
import { textLinkClass } from "@/ui/text-link";
import { wayToScanner } from "../scannen/way";
import { changeRangeAction } from "./actions";
import type { Row } from "./rows";
import { useShoppingStore } from "./shopping-provider";
import { dayText, occasionsText, occasionText } from "./texts";

/** What a chosen day needs its things for. */
export function ForDay({ day, meals }: { day: string; meals: ListMeal[] }) {
  const { t, locale } = useI18n();
  const dishes = new Map(meals.filter(({ date }) => date === day).map(({ title, titleLang }) => [title, titleLang]));
  return (
    <p className="font-semibold hyphens-auto">
      <FilledText text={t.shopping.forDishes} name="dishes">
        {listParts([...dishes.keys()], locale).map(({ type, value }, i) => (
          type === "element" ? <span key={i} lang={dishes.get(value)}>{value}</span> : value
        ))}
      </FilledText>
    </p>
  );
}

/** The end of the shopping: the plate is full. */
export function AllDone({ list, rows }: { list: ListView; rows: Row[] }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const texts = t.shopping.done;
  const count = (state: Row["state"]) => rows.filter((row) => row.state === state).length;
  const counts = [
    count("bought") > 0 && plural(texts.bought, count("bought"), locale),
    count("have") > 0 && plural(texts.have, count("have"), locale),
  ].filter(Boolean);
  return (
    <div role="status" tabIndex={-1} data-all-done className="grid animate-rise outline-none justify-items-center gap-1 px-2 pt-2 pb-4 text-center">
      <span className="relative mb-3 grid place-items-center">
        <Plate className="size-28 p-0.5 text-outline" />
        <Check className="absolute size-14" strokeWidth={2.5} aria-hidden="true" />
      </span>
      <h2 className="text-lg">{texts.title}</h2>
      <p className="text-muted">{counts.join(", ")}.</p>
      <p className="text-muted">{fill(texts.text, { day: dayText(list.endDate, i18n) })}</p>
      <p className="mt-3 text-balance">{texts.scan}</p>
      <Link href={wayToScanner("/einkauf")} className={`${buttonClass()} mt-2`}>
        <ScanBarcode className="size-5" aria-hidden="true" />
        {t.scan.title}
      </Link>
    </div>
  );
}

export function NothingMissing({ list }: { list: ListView }) {
  const i18n = useI18n();
  const { title, text } = i18n.t.shopping.nothing;
  return <EmptyState title={fill(title, { day: dayText(list.endDate, i18n) })} text={text} />;
}

/** The last day is over, so what is not on the list says nothing about what is missing. */
export function Ended({ list }: { list: ListView }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <div className="grid gap-3">
      <h2 className="text-lg">{fill(t.shopping.ended.title, { day: dayText(list.endDate, i18n) })}</h2>
      {list.uncovered.length > 0 ? <Meals title={t.shopping.ended.uncovered} meals={list.uncovered} /> : <p className="text-muted">{t.shopping.ended.text}</p>}
      <div className="mt-1 grid gap-3 wide:grid-cols-[repeat(2,auto)] wide:justify-start">
        <Link href="/einkauf/check" className={buttonClass()}>
          {t.shopping.newList}
        </Link>
        {list.uncovered.length > 0 && <Extend list={list} />}
      </div>
    </div>
  );
}

/** A quiet hint, as the plan goes on after the last day most of the time. */
export function Uncovered({ list }: { list: ListView }) {
  const i18n = useI18n();
  if (list.uncovered.length === 0) return null;
  return (
    <div className="text-sm text-muted">
      <p>
        {i18n.t.shopping.uncovered}: {occasionsText(list.uncovered, i18n)}
      </p>
      <Extend list={list} isQuiet />
    </div>
  );
}

const MAX_NAMED = 3;

function Meals({ title, meals }: { title: string; meals: ListMeal[] }) {
  const i18n = useI18n();
  const more = meals.length - MAX_NAMED;
  return (
    <div>
      <p className="font-semibold">{title}</p>
      <ul className="text-muted">
        {meals.slice(0, MAX_NAMED).map((meal) => (
          <li key={meal.id}>{occasionText(meal, i18n)}</li>
        ))}
        {more > 0 && <li>{plural(i18n.t.shopping.moreMeals, more, i18n.locale)}</li>}
      </ul>
    </div>
  );
}

const QUIET = `${textLinkClass} justify-self-start text-base`;

/**
 * One tap takes in what is planned for the week after the last day. If the list cannot go on for so long, the quiet
 * hint leads to a new one, as `Ended` does anyway.
 */
function Extend({ list: { uncovered, latestEnd }, isQuiet }: { list: ListView; isQuiet?: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const store = useShoppingStore();
  const [state, run, isBusy, isLate] = useAction<FormState>(async (previous, form) => {
    const next = await changeRangeAction(previous, form);
    if (!next.error) await store.refresh();
    return next;
  }, {});
  const endDate = suggestedEnd(uncovered.map(({ date }) => date), uncovered[0]!.date);
  // The plan can go further than a list.
  if (!isPossibleEnd(endDate, todayInZurich())) return null;
  const day = dayText(endDate, i18n);
  // It stays when the page learns with the next poll that the list cannot grow any more.
  const error = state.error && !isBusy && <FormMessage tone="error">{t.errors[state.error]}</FormMessage>;
  if (endDate > latestEnd) {
    const link = isQuiet && (
      <Link href={`/einkauf/check?bis=${endDate}`} className={QUIET}>
        {fill(t.shopping.newListUntil, { day })}
      </Link>
    );
    return (error || link) && <div className="grid gap-3">{error}{link}</div>;
  }
  const text = fill(t.shopping.extend, { day });
  const extend = () => {
    if (!isBusy) run({ endDate });
  };
  return (
    <div className="grid gap-3">
      {error}
      {isQuiet ? (
        <button
          type="button"
          onClick={extend}
          aria-disabled={isBusy || undefined}
          className={`${QUIET} aria-disabled:opacity-60`}
        >
          {text}
        </button>
      ) : (
        <PendingButton variant="secondary" pending={isBusy} onClick={extend}>
          {text}
        </PendingButton>
      )}
      <LateNote isLate={isLate} about="press" />
    </div>
  );
}
