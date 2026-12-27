"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { isPossibleEnd } from "@/domain/list-days";
import { LateNote } from "@/forms/late-note";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { Question as QuestionData } from "@/server/quick-check";
import { ActionBar } from "@/ui/action-bar";
import { DayField } from "@/ui/day-field";
import { FormMessage } from "@/ui/form-message";
import { List } from "@/ui/list";
import { PageHeader } from "@/ui/page-header";
import { PendingButton } from "@/ui/pending-button";
import { Switch } from "@/ui/switch";
import { createListAction } from "../actions";
import { dayText } from "../texts";
import { Question } from "./question";
import { useAnswers } from "./use-answers";

type NewListProps = {
  endDate: string;
  today: string;
  /** The days from today on with a meal to shop for. */
  mealDays: string[];
  questions: QuestionData[];
  /** The list that the new one takes the place of. */
  replaces: string | null;
  hasOpenNotes: boolean;
};

/**
 * Up to when, and what is still there. Nothing here has to be answered, so the list can be made at any moment
 * with one tap.
 */
export function NewList({ endDate, today, mealDays, questions, replaces, hasOpenNotes }: NewListProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const texts = t.newList;
  const router = useRouter();
  const [chosen, setChosen] = useState(endDate);
  const [isLoading, startLoading] = useTransition();
  const [carryOver, setCarryOver] = useState(true);
  const [state, run, isCreating, isListLate] = useAction(createListAction, {});
  const [isWaiting, setIsWaiting] = useState(false);
  const [areAnswersLate, setAreAnswersLate] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const isToldOfAmount = useRef(false);
  const { shown, answers, answer, allSaved } = useAnswers(questions);
  const isBusy = isWaiting || isCreating;
  const planned = mealDays.filter((day) => day <= chosen).length;

  const choose = (day: string) => {
    setChosen(day);
    // What has to be asked depends on the meals up to that day.
    startLoading(() => router.replace(`/einkauf/check?bis=${day}`, { scroll: false }));
  };
  const create = async () => {
    // A field that still has the focus has not sent its amount yet.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    setIsWaiting(true);
    setAreAnswersLate(false);
    const result = await allSaved();
    setIsWaiting(false);
    setAreAnswersLate(result === "late");
    const unclear = list.current?.querySelector<HTMLElement>("[aria-invalid=true]");
    // Told once, and does not stand in the way a second time, like an answer that could not be saved.
    if (unclear && !isToldOfAmount.current) {
      isToldOfAmount.current = true;
      unclear.focus();
    } else if (result === "saved") run({ endDate: chosen, carryOver: carryOver ? "yes" : "", replaces: replaces ?? "" });
    else list.current?.querySelector("[role=alert]")?.scrollIntoView({ block: "center" });
  };

  return (
    <div className="@container wide:max-w-2xl">
      <PageHeader title={texts.title} text={texts.until} back={{ href: "/einkauf", label: t.shopping.title }} />
      {/* What gets the focus comes out from behind the button. */}
      <div className="-mt-2 grid grid-cols-[minmax(0,1fr)] gap-8 max-wide:**:scroll-mb-[calc(9.5rem+env(safe-area-inset-bottom)+var(--notes,0px))] wide:**:scroll-mb-[calc(5.5rem+var(--notes,0px))]">
        <section aria-label={texts.until} className="grid gap-3">
          <DayField date={chosen} today={today} isPossible={(day) => isPossibleEnd(day, today)} planned={mealDays} isRange onChange={choose} />
          <p aria-live="polite">
            <strong className="block font-semibold">{fill(texts.chosen, { day: dayText(chosen, i18n) })}</strong>
            <span className="text-muted">{planned > 0 ? plural(texts.plannedDays, planned, locale) : texts.nothingPlanned}</span>
          </p>
          {hasOpenNotes && <Switch label={texts.carryOver} checked={carryOver} onCheckedChange={setCarryOver} />}
        </section>
        {shown.length > 0 && (
          <section ref={list} aria-labelledby="questions" aria-busy={isLoading} className="transition-opacity aria-busy:opacity-60">
            <h2 id="questions" className="text-lg">
              {texts.questions}
            </h2>
            <p className="mb-2 text-muted">{texts.questionsText}</p>
            <List>
              {shown.map((question) => (
                <Question key={question.foodId} question={question} given={answers[question.foodId]} onAnswer={(given) => answer(question.foodId, given)} />
              ))}
            </List>
          </section>
        )}
      </div>
      {/* The questions can be many, so the button stays in sight on wide screens as well. */}
      <div className="contents wide:bottom-[var(--notes,0px)] wide:block wide:bg-ground wide:screen-high:sticky">
        <ActionBar>
          {state.error && !isBusy && <FormMessage tone="error">{t.errors[state.error]}</FormMessage>}
          <PendingButton pending={isBusy} onClick={create}>
            {isBusy ? texts.pending : texts.submit}
          </PendingButton>
          <LateNote isLate={isListLate || areAnswersLate} about="press" />
        </ActionBar>
      </div>
    </div>
  );
}
