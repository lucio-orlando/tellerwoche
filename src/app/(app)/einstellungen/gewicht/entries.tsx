"use client";

import { ChevronRight } from "lucide-react";
import { type FormEvent, type RefObject, useEffect, useRef, useState } from "react";
import { dateOf } from "@/domain/dates";
import type { Weighing } from "@/domain/weight";
import { useI18n } from "@/i18n/client";
import { fill, formatDate } from "@/i18n/format";
import { Button } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { List } from "@/ui/list";
import { ListHeading } from "@/ui/list-heading";
import { PendingButton } from "@/ui/pending-button";
import { Sheet, SheetBody, SheetFooter, SheetHeader, useSheetLock } from "@/ui/sheet";
import { dayText, kilos } from "./texts";
import { useTypedWeight } from "./use-typed-weight";
import type { Change, SendChange } from "./use-weight-change";
import { WeightField } from "./weight-field";

/** Two weeks, which is what the average and its change are made of. */
const SHOWN_AT_FIRST = 14;

/** What holds everything about the weight. */
export const WEIGHTS_ID = "weights";
const HEADING_ID = "weight-entries";
const idOf = (day: string) => `weight-${day}`;

/** To the entry of this day, to the title of the list if it has none, or to the page if there is no list. */
function focusEntry(day: string) {
  const target = [idOf(day), HEADING_ID, WEIGHTS_ID].map((id) => document.getElementById(id)).find((element) => element !== null);
  target?.focus({ preventScroll: true });
}

/** For after a change was taken back, when the button that did it is gone. */
export function useFocusOnEntry(weighings: Weighing[]) {
  const wanted = useRef<string | null>(null);
  // The answer comes before the entries do. An entry that goes takes the focus with it, and one that comes should have it.
  useEffect(() => {
    if (wanted.current === null) return;
    const holder = document.activeElement;
    if (holder === document.body || holder?.id === HEADING_ID || holder?.id === WEIGHTS_ID) focusEntry(wanted.current);
    wanted.current = null;
  }, [weighings]);
  return (day: string) => {
    wanted.current = day;
    setTimeout(() => focusEntry(day));
  };
}

type EntriesProps = {
  weighings: Weighing[];
  today: string;
  send: SendChange;
  onDone: (change: Change) => void;
  /** Where the focus goes after a change. */
  focusAfter: RefObject<HTMLElement | null>;
};

/** Everything that was measured, the newest first. It is what the chart shows, in numbers. */
export function Entries({ weighings, today, send, onDone, focusAfter }: EntriesProps) {
  const { t, locale } = useI18n();
  const [showsAll, setShowsAll] = useState(false);
  const [opened, setOpened] = useState<Weighing | null>(null);
  const shown = showsAll ? weighings : weighings.slice(0, SHOWN_AT_FIRST);
  const showAll = () => {
    setShowsAll(true);
    // Once it is there.
    setTimeout(() => focusEntry(weighings[SHOWN_AT_FIRST]!.day));
  };
  return (
    <>
      {weighings.length > 0 && (
        <section aria-labelledby={HEADING_ID}>
          <ListHeading id={HEADING_ID} tabIndex={-1}>
            {t.weight.entries}
          </ListHeading>
          <List>
            {shown.map((entry) => {
              const [day, weight] = [dayText(entry.day, today, locale), kilos(entry.weight, locale)];
              return (
                <li key={entry.day}>
                  <button
                    id={idOf(entry.day)}
                    type="button"
                    onClick={() => setOpened(entry)}
                    className="flex min-h-14 w-full items-center gap-4 px-4 py-2 text-left -outline-offset-4 hover:bg-quiet wide:px-5"
                  >
                    <span className="flex min-w-0 grow flex-wrap items-baseline justify-between gap-x-4">
                      <span suppressHydrationWarning className="first-letter:uppercase">
                        {day}
                      </span>
                      <span className="text-row font-semibold tabular-nums">
                        {fill(t.weight.entry, { weight })}
                        <span className="sr-only">{t.weight.change}</span>
                      </span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </List>
          {shown.length < weighings.length && (
            <div className="mt-2 grid">
              <Button variant="secondary" onClick={showAll}>
                {fill(t.weight.showAll, { count: weighings.length })}
              </Button>
            </div>
          )}
        </section>
      )}
      {/* Always there, as it has to close in an orderly way after the last entry was deleted. */}
      <Sheet open={opened !== null} onClose={() => setOpened(null)} isShort focusAfter={focusAfter}>
        {opened && (
          <EntryForm
            key={opened.day}
            entry={opened}
            stored={weighings.find(({ day }) => day === opened.day)?.weight}
            send={send}
            onDone={(change) => {
              setOpened(null);
              onDone(change);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

type EntryFormProps = {
  /** As it was when somebody opened it. */
  entry: Weighing;
  /** What the day holds by now. */
  stored: number | undefined;
  send: SendChange;
  onDone: (change: Change) => void;
};

/** Corrects or deletes one entry. Neither asks first, as both can be taken back. */
function EntryForm({ entry: { day, weight }, stored, send, onDone }: EntryFormProps) {
  const { t, locale } = useI18n();
  const { typed, type, save, remove, isBusy, isWrong, failure, body } = useTypedWeight(kilos(weight, locale), send, onDone);
  useSheetLock(isBusy);
  const date = formatDate(dateOf(day), locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(day);
  };
  return (
    <form ref={body} onSubmit={submit} noValidate className="contents">
      <SheetHeader title={date.charAt(0).toUpperCase() + date.slice(1)} />
      <SheetBody>
        <div className="grid gap-4">
          {failure && <FormMessage tone="error">{t.errors[failure]}</FormMessage>}
          <WeightField
            typed={typed}
            hint={stored && stored !== weight ? fill(t.weight.replaces, { weight: kilos(stored, locale) }) : undefined}
            isWrong={isWrong}
            onType={type}
          />
        </div>
      </SheetBody>
      <SheetFooter>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
          <PendingButton variant="secondary" pending={isBusy} onClick={() => remove(day)}>
            {t.weight.remove}
          </PendingButton>
          <PendingButton type="submit" pending={isBusy}>
            {isBusy ? t.plan.pending : t.actions.save}
          </PendingButton>
        </div>
      </SheetFooter>
    </form>
  );
}
