"use client";

import { CalendarDays, History, ListPlus } from "lucide-react";
import { useState } from "react";
import { todayInZurich } from "@/domain/dates";
import { isPossibleEnd } from "@/domain/list-days";
import type { FormState } from "@/forms/form-state";
import { LateNote } from "@/forms/late-note";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { ListView } from "@/server/shopping";
import { Button } from "@/ui/button";
import { DayField } from "@/ui/day-field";
import { FormMessage } from "@/ui/form-message";
import { List, ListRow } from "@/ui/list";
import { PendingButton } from "@/ui/pending-button";
import { Sheet, SheetBody, SheetFooter, SheetHeader, useSheetLock } from "@/ui/sheet";
import { changeRangeAction } from "./actions";
import { useShoppingStore } from "./shopping-provider";
import { dayText } from "./texts";

type ListOptionsProps = { list: ListView; mealDays: string[]; hasEarlier: boolean };

/** What is seldom needed, and never while shopping. */
export function ListOptions({ list, mealDays, hasEarlier }: ListOptionsProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  return (
    <section aria-label={t.shopping.list}>
      <List>
        <ListRow
          icon={CalendarDays}
          title={t.shopping.lastDay}
          text={dayText(list.endDate, i18n)}
          action={
            <button type="button" onClick={() => setIsOpen(true)} aria-label={t.shopping.changeLastDay} className="min-h-11 rounded-field font-semibold text-ink underline underline-offset-4 @min-[9.5rem]:shrink-0">
              {t.review.change}
            </button>
          }
        />
        <ListRow icon={ListPlus} title={t.shopping.newList} href="/einkauf/check" />
        {hasEarlier && <ListRow icon={History} title={t.shopping.earlier} href="/einkauf/frueher" />}
      </List>
      <Sheet open={isOpen} onClose={close} isShort>
        <LastDay list={list} mealDays={mealDays} onDone={close} />
      </Sheet>
    </section>
  );
}

function LastDay({ list, mealDays, onDone }: { list: ListView; mealDays: string[]; onDone: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const store = useShoppingStore();
  const today = todayInZurich();
  const isPossible = (day: string) => isPossibleEnd(day, today, list.startDate) && day <= list.latestEnd;
  const [endDate, setEndDate] = useState(list.endDate);
  const [state, run, isBusy, isLate] = useAction<FormState>(async (previous, form) => {
    const next = await changeRangeAction(previous, form);
    if (next.error) return next;
    await store.refresh();
    onDone();
    return next;
  }, {});
  useSheetLock(isBusy);
  return (
    <>
      <SheetHeader title={t.shopping.changeLastDay} />
      <SheetBody>
        <p className="mb-4">{fill(t.shopping.untilAtMost, { day: dayText(list.latestEnd, i18n) })}</p>
        <DayField date={endDate} today={today} isPossible={isPossible} planned={mealDays} isRange onChange={setEndDate} />
      </SheetBody>
      <SheetFooter>
        {state.error && !isBusy && <FormMessage tone="error">{t.errors[state.error]}</FormMessage>}
        <PendingButton pending={isBusy} onClick={() => (endDate === list.endDate ? onDone() : run({ endDate }))}>
          {isBusy ? t.plan.pending : t.actions.save}
        </PendingButton>
        <LateNote isLate={isLate} about="press" />
        <Button variant="secondary" onClick={onDone}>
          {t.actions.cancel}
        </Button>
      </SheetFooter>
    </>
  );
}
