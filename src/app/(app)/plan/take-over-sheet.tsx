"use client";

import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { type RefObject, useId, useState } from "react";
import { addDays, dateOf, daysOf } from "@/domain/dates";
import { MAX_TAKEN } from "@/domain/taking-over";
import { useTimedAction } from "@/forms/use-timed-action";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, formatDays, plural } from "@/i18n/format";
import type { ErrorCode } from "@/messages";
import type { EarlierWeek, OfferedMeal, TakeOverInput } from "@/server/take-over";
import { Button } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { LoadingState } from "@/ui/loading-state";
import { PendingButton } from "@/ui/pending-button";
import { Sheet, SheetBody, SheetFooter, SheetHeader, useSheetLock } from "@/ui/sheet";
import { newId } from "./new-id";
import { takeOverAction } from "./take-over-actions";
import { weekName } from "./texts";
import { chosenNow, dayState, isWaiting, tick, type Ticks } from "./ticks";
import { useEarlierWeek } from "./use-earlier-week";
import { dayName, type WeekData } from "./week-data";

type TakeOverSheetProps = {
  week: WeekData;
  open: boolean;
  onClose: () => void;
  /** With the IDs of the meals that are planned now. */
  onDone: (mealIds: string[]) => void;
  /** Gets the focus then. */
  undoButton: RefObject<HTMLButtonElement | null>;
};

/** Plans the meals of an earlier week again. */
export function TakeOverSheet({ open, onClose, undoButton, ...props }: TakeOverSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} focusAfter={undoButton}>
      {open && <TakeOver {...props} />}
    </Sheet>
  );
}

function TakeOver({ week: { monday, today }, onDone }: Pick<TakeOverSheetProps, "week" | "onDone">) {
  const { t, locale } = useI18n();
  const timed = useTimedAction();
  const [wantedWeek, setWantedWeek] = useState<number>();
  const { result, reload } = useEarlierWeek(monday, wantedWeek);
  const [weeks, setWeeks] = useState<number[]>([]);
  const [ticks, setTicks] = useState<Ticks>(new Map());
  const [error, setError] = useState<ErrorCode | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // Sent, but nobody knows whether it has arrived. Only the very same request can be sent again without a risk.
  const [sent, setSent] = useState<TakeOverInput | null>(null);
  useSheetLock(isBusy);

  const earlier = result === "failed" ? null : result;
  if (earlier && earlier.weeks !== weeks) setWeeks(earlier.weeks);
  const weeksAgo = wantedWeek ?? earlier?.weeksAgo;
  const meals = earlier?.meals ?? [];
  const chosen = chosenNow(meals, ticks);
  const isLocked = isBusy || sent !== null;
  const change = (some: OfferedMeal[], isTicked: boolean) => {
    if (isLocked) return;
    setTicks(tick(ticks, some, isTicked));
    setError(null);
  };
  const page = (to: number) => {
    if (isLocked) return;
    setWantedWeek(to);
    setError(null);
  };

  const submit = async () => {
    if (!earlier) return;
    if (chosen.size === 0) return setError("takeOverNothing");
    if (chosen.size > MAX_TAKEN) return setError("takeOverTooMany");
    const request = sent ?? requestFor(monday, earlier, chosen);
    setIsBusy(true);
    setError(null);
    const answer = await timed(takeOverAction, { request: JSON.stringify(request) });
    if (answer === "leaving") return;
    setIsBusy(false);
    if ("taken" in answer && answer.taken) return onDone(answer.taken);
    const isUnknown = answer.error === "unconfirmed";
    setSent(isUnknown ? request : null);
    setError(isUnknown ? "takeOverUnconfirmed" : answer.error!);
    if (!isUnknown) reload();
  };

  return (
    <>
      <SheetHeader title={t.takeOver.title}>
        {weeksAgo !== undefined && <Pager monday={monday} today={today} weeksAgo={weeksAgo} weeks={weeks} isLocked={isLocked} onPage={page} />}
      </SheetHeader>
      <SheetBody>
        {result === undefined && <LoadingState />}
        {result === null && <p className="text-muted">{t.takeOver.none}</p>}
        {result === "failed" && (
          <div className="grid justify-items-start gap-3">
            <FormMessage tone="error">{t.takeOver.failed}</FormMessage>
            <Button variant="secondary" onClick={reload}>
              {t.plan.tryAgain}
            </Button>
          </div>
        )}
        {earlier && <Meals meals={meals} monday={monday} today={today} chosen={chosen} isLocked={isLocked} onTick={change} />}
      </SheetBody>
      {result !== null && result !== "failed" && (
        <SheetFooter>
          {error && !isBusy && <FormMessage tone="error">{fill(t.errors[error], { count: MAX_TAKEN })}</FormMessage>}
          <PendingButton pending={isBusy || !earlier} onClick={() => void submit()}>
            {isBusy ? t.takeOver.pending : chosen.size > 0 ? plural(t.takeOver.submit, chosen.size, locale) : t.takeOver.submitNone}
          </PendingButton>
        </SheetFooter>
      )}
    </>
  );
}

function requestFor(monday: string, { weeksAgo, meals }: EarlierWeek, chosen: ReadonlySet<string>): TakeOverInput {
  const wanted = meals.filter(({ id }) => chosen.has(id));
  // They are all planned at the same moment, and then the week goes by their IDs: two in one place keep their order.
  const ids = wanted.map(newId).sort();
  return { monday, weeksAgo, meals: wanted.map(({ id, version, beside }, i) => ({ from: id, version, beside, id: ids[i]! })) };
}

type PagerProps = { monday: string; today: string; weeksAgo: number; weeks: number[]; isLocked: boolean; onPage: (weeksAgo: number) => void };

/** Only leads to weeks from which there is something to take. */
function Pager({ monday, today, weeksAgo, weeks, isLocked, onPage }: PagerProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const from = addDays(monday, -7 * weeksAgo);
  const step = (to: number | undefined) => (to === undefined || isLocked ? undefined : () => onPage(to));
  return (
    <div className="flex items-center justify-between gap-2">
      <Arrow label={t.takeOver.earlier} icon={ChevronLeft} onPress={step(weeks.find((other) => other > weeksAgo))} />
      <p aria-live="polite" className="min-w-0 text-center">
        <span className="block font-semibold">{weekName(from, today, i18n)}</span>{" "}
        <span className="block text-sm text-muted">{formatDays(dateOf(from), dateOf(addDays(from, 6)), locale, "long")}</span>
      </p>
      <Arrow label={t.takeOver.later} icon={ChevronRight} onPress={step(weeks.findLast((other) => other < weeksAgo))} />
    </div>
  );
}

/** Keeps the focus where it leads no further, or the keyboard would have to start again. */
function Arrow({ label, icon: Icon, onPress }: { label: string; icon: LucideIcon; onPress?: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={!onPress || undefined}
      onClick={onPress}
      className="grid size-11 shrink-0 place-items-center rounded-control text-enamel hover:bg-enamel-soft aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent"
    >
      <Icon className="size-5" aria-hidden="true" />
    </button>
  );
}

type ChoiceProps = { chosen: ReadonlySet<string>; isLocked: boolean; onTick: (meals: OfferedMeal[], isTicked: boolean) => void };

function Meals({ meals, monday, today, ...choice }: ChoiceProps & { meals: OfferedMeal[]; monday: string; today: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  // Of days that are over, nothing comes along, so one sentence is enough.
  const coming = meals.filter(({ obstacle }) => obstacle !== "past");
  const days = [...new Set(coming.map(({ date }) => date))];
  const past = pastText(monday, today, i18n);
  return (
    <div className="grid gap-4">
      {past && <p className="rounded-control bg-ground px-3.5 py-2.5">{past}</p>}
      {days.length === 0 && <p className="text-muted">{t.takeOver.nothing}</p>}
      {days.map((day) => (
        <DayChoice key={day} name={dayName(day, i18n)} meals={coming.filter(({ date }) => date === day)} {...choice} />
      ))}
    </div>
  );
}

function pastText(monday: string, today: string, i18n: I18n): string | null {
  const { t } = i18n;
  const past = daysOf(monday, addDays(monday, 6)).filter((date) => date < today);
  if (past.length === 0) return null;
  const [first, last] = [past[0]!, past.at(-1)!].map((date) => dayName(date, i18n)) as [string, string];
  return capital(fill(past.length === 1 ? t.takeOver.pastDay : t.takeOver.pastDays, { first, last }));
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * One that cannot be ticked is dashed and see-through. Browsers only make it a little paler, which nobody notices in
 * the dark. With a tick or a line in it, it stays theirs, as nothing is unclear then.
 */
const boxClass =
  "size-6 shrink-0 accent-enamel disabled:not-checked:not-indeterminate:appearance-none disabled:not-checked:not-indeterminate:rounded-sm " +
  "disabled:not-checked:not-indeterminate:border-2 disabled:not-checked:not-indeterminate:border-dashed disabled:not-checked:not-indeterminate:border-outline";

/** A day, which can be ticked as a whole, and its meals. */
function DayChoice({ name, meals, chosen, isLocked, onTick }: ChoiceProps & { name: string; meals: OfferedMeal[] }) {
  const id = useId();
  const state = dayState(meals, chosen);
  return (
    <section aria-labelledby={id} className="overflow-hidden rounded-control border-2 border-ground">
      <h3 className="bg-ground font-semibold">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 has-disabled:cursor-default">
          <input
            type="checkbox"
            ref={(box) => {
              if (box) box.indeterminate = state === "some";
            }}
            checked={state === "all"}
            disabled={isLocked || state === "nothing"}
            onChange={() => onTick(meals, state !== "all")}
            className={boxClass}
          />
          <span id={id} className="inline-block first-letter:uppercase">
            {name}
          </span>
        </label>
      </h3>
      <ul className="divide-y-2 divide-ground">
        {meals.map((meal) => (
          <MealChoice key={meal.id} meal={meal} chosen={chosen} isLocked={isLocked} onTick={onTick} />
        ))}
      </ul>
    </section>
  );
}

function MealChoice({ meal, chosen, isLocked, onTick }: ChoiceProps & { meal: OfferedMeal }) {
  const i18n = useI18n();
  const id = useId();
  const isChosen = chosen.has(meal.id);
  const isOut = meal.obstacle !== null || isWaiting(meal, chosen);
  return (
    <li>
      <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 has-disabled:cursor-default">
        <input
          type="checkbox"
          checked={isChosen}
          disabled={isLocked || isOut}
          onChange={() => onTick([meal], !isChosen)}
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-facts`}
          className={boxClass}
        />
        <span className="min-w-0">
          <span id={`${id}-title`} lang="de" className={`block font-semibold hyphens-auto [font-stretch:88%] ${isChosen ? "" : "text-muted"}`}>
            {meal.title}
          </span>
          <span id={`${id}-facts`} className="block text-sm text-muted">
            {factsOf(meal, chosen, i18n).join(" · ")}
          </span>
        </span>
      </label>
    </li>
  );
}

/** Which meal of the day it is, and what is worth knowing before ticking it. */
function factsOf(meal: OfferedMeal, chosen: ReadonlySet<string>, { t }: I18n): string[] {
  const { obstacle, beside, wasSkipped, slot } = meal;
  const texts = { ...t.takeOver.obstacles, noServings: t.week.noServings, past: "" };
  if (obstacle) return [t.slots[slot], texts[obstacle]];
  return [
    t.slots[slot],
    isWaiting(meal, chosen) && t.takeOver.withDish,
    beside > 0 && t.takeOver.isBeside,
    wasSkipped && t.week.skipped,
  ].flatMap((fact) => fact || []);
}
