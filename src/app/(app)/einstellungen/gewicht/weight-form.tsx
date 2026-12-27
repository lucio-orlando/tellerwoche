"use client";

import { type FormEvent, useRef, useState } from "react";
import { useTypedEarly } from "@/client/use-typed-early";
import { dateOf } from "@/domain/dates";
import { FIRST_DAY, type Weighing } from "@/domain/weight";
import { useI18n } from "@/i18n/client";
import { fill, formatDate } from "@/i18n/format";
import { DayField } from "@/ui/day-field";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { textLinkClass } from "@/ui/text-link";
import { kilos } from "./texts";
import { useTypedWeight } from "./use-typed-weight";
import type { Change, SendChange } from "./use-weight-change";
import { WeightField } from "./weight-field";

type WeightFormProps = { weighings: Weighing[]; today: string; send: SendChange; onDone: (change: Change) => void };

/** For the weight of today, or of an earlier day. */
export function WeightForm({ weighings, today, send, onDone }: WeightFormProps) {
  const { t, locale } = useI18n();
  // As long as nobody has chosen a day, it follows the clock.
  const [chosen, setChosen] = useState<string | null>(null);
  const [isDayOpen, setIsDayOpen] = useState(false);
  const day = chosen ?? today;
  const { typed, type, save, isBusy, isWrong, failure, body } = useTypedWeight("", send, (change) => {
    type("");
    // Or the next weight would land on the earlier day as well.
    setChosen(null);
    setIsDayOpen(false);
    onDone(change);
  });
  const field = useRef<HTMLInputElement>(null);
  useTypedEarly(field, type);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(day, chosen === null);
  };
  const stored = weighings.find((one) => one.day === day);
  const date = formatDate(dateOf(day), locale, { weekday: "long", day: "numeric", month: "long" });
  return (
    <form ref={body} onSubmit={submit} noValidate className="@container grid gap-4">
      {failure && <FormMessage tone="error">{t.errors[failure]}</FormMessage>}
      <div>
        {/* The link is higher than its words, which would look like empty space above them. */}
        <div className={`flex flex-wrap items-center justify-between gap-x-4 ${isDayOpen ? "" : "-mt-2"}`}>
          <p suppressHydrationWarning className="font-medium first-letter:uppercase">
            {day === today ? fill(t.weight.today, { date }) : date}
          </p>
          {!isDayOpen && (
            <button
              type="button"
              onClick={() => setIsDayOpen(true)}
              className={textLinkClass}
            >
              {t.weight.otherDay}
            </button>
          )}
        </div>
        {isDayOpen && (
          <DayField date={day} today={today} isPossible={(date) => date >= FIRST_DAY && date <= today} onChange={(date) => !isBusy && setChosen(date)} />
        )}
      </div>
      <WeightField
        typed={typed}
        hint={stored ? fill(t.weight.replaces, { weight: kilos(stored.weight, locale) }) : t.weight.example}
        isWrong={isWrong}
        field={field}
        onType={type}
      />
      <PendingButton type="submit" pending={isBusy}>
        {isBusy ? t.plan.pending : t.actions.save}
      </PendingButton>
    </form>
  );
}
