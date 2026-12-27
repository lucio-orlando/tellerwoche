"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import type { MealStatus } from "@/domain/meal";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { Segments } from "@/ui/segments";
import type { When } from "./draft";
import { occasionsText, statusText } from "./texts";
import type { Meal } from "./week-data";

// What can be done with a stored meal besides changing it. Everything that takes something else along asks first.

/** Of a dish: what is planned of it on other days, in words. */
export const leftoversText = (forms: { one: string; other: string }, leftovers: When[], i18n: I18n, monday: string) =>
  fill(leftovers.length === 1 ? forms.one : forms.other, { when: occasionsText(leftovers, i18n, monday) });

export type Marking = {
  meal: Meal;
  leftovers: When[];
  monday: string;
  onMark: (status: MealStatus, options: { removeLeftovers: boolean }) => void;
};

/** Marks a meal at once, without saving. If it was skipped, there are no leftovers of it either, so that is a question. */
export function useMarking({ meal, leftovers, monday, onMark }: Marking): { mark: (status: MealStatus) => void; question: ReactNode } {
  const i18n = useI18n();
  const { t } = i18n;
  const [isAsking, setIsAsking] = useState(false);
  const mark = (status: MealStatus) => {
    if (status === meal.status) return;
    if (status === "skipped" && leftovers.length > 0) setIsAsking(true);
    else onMark(status, { removeLeftovers: false });
  };
  const question = (
    <ConfirmDialog
      open={isAsking}
      onOpenChange={setIsAsking}
      title={fill(t.plan.skipTitle, { title: meal.title })}
      text={leftoversText(t.plan.skipWithLeftovers, leftovers, i18n, monday)}
      confirm={t.plan.skip}
      tone="danger"
      onConfirm={() => onMark("skipped", { removeLeftovers: true })}
    />
  );
  return { mark, question };
}

/** Whether a meal of the past took place, as that is what somebody opens it for. It cannot be only planned any more. */
export function StatusField({ isPending, ...marking }: Marking & { isPending: boolean }) {
  const i18n = useI18n();
  const { mark, question } = useMarking(marking);
  const { meal } = marking;
  const options = (["cooked", "skipped"] as const).map((value) => ({ value, label: statusText(value, meal, i18n) }));
  return (
    <>
      <Segments<MealStatus> label={i18n.t.plan.status} options={options} value={meal.status} onChange={mark} isPending={isPending} />
      {question}
    </>
  );
}

type LeaveLinkProps = {
  href: string;
  /** What it says to a screen reader, where that is more than the words in it. */
  label?: string;
  isUnsaved: boolean;
  /** What drops the changes and goes there. */
  confirm: string;
  className?: string;
  children: ReactNode;
};

const TEXT_LINK = "inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4";

/** Leads out of the sheet, and asks before that drops what is not saved yet. */
export function LeaveLink({ href, label, isUnsaved, confirm, className = TEXT_LINK, children }: LeaveLinkProps) {
  const { t } = useI18n();
  const router = useRouter();
  const [isAsking, setIsAsking] = useState(false);
  return (
    <>
      <Link
        href={href}
        replace
        aria-label={label}
        onClick={(event) => {
          const isNewTab = event.metaKey || event.ctrlKey || event.shiftKey;
          if (!isUnsaved || isNewTab) return;
          event.preventDefault();
          setIsAsking(true);
        }}
        className={className}
      >
        {children}
      </Link>
      <ConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={t.plan.leaveTitle}
        text={t.plan.leaveText}
        confirm={confirm}
        tone="danger"
        onConfirm={() => router.replace(href)}
      />
    </>
  );
}
