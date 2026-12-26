"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState } from "react";
import type { MealStatus } from "@/domain/meal";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import type { When } from "./draft";
import { occasionsText, statusText } from "./texts";
import { dayName, type Meal } from "./week-data";

// What can be done with a stored meal besides changing it. Everything that takes something else along asks first.

/** Of a dish: what is planned of it on other days, in words. */
const leftoversText = (forms: { one: string; other: string }, leftovers: When[], i18n: I18n, monday: string) =>
  fill(leftovers.length === 1 ? forms.one : forms.other, { when: occasionsText(leftovers, i18n, monday) });

type StatusFieldProps = {
  meal: Meal;
  leftovers: When[];
  monday: string;
  /** What is past was cooked or skipped, and cannot be only planned any more. */
  isPast: boolean;
  onMark: (status: MealStatus, options: { removeLeftovers: boolean }) => void;
};

/** Whether the meal took place. A press counts at once, without saving. */
export function StatusField({ meal, leftovers, monday, isPast, onMark }: StatusFieldProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const [isAsking, setIsAsking] = useState(false);
  const press = (status: MealStatus) => {
    if (status === meal.status) return;
    if (status === "skipped" && leftovers.length > 0) setIsAsking(true);
    else onMark(status, { removeLeftovers: false });
  };
  const statuses: MealStatus[] = isPast ? ["cooked", "skipped"] : ["planned", "cooked", "skipped"];
  return (
    <div role="group" aria-labelledby={id}>
      <h3 id={id} className="sr-only">
        {t.plan.status}
      </h3>
      <div className="grid gap-1.5 @min-[17rem]:auto-cols-fr @min-[17rem]:grid-flow-col">
        {statuses.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={status === meal.status}
            onClick={() => press(status)}
            className="min-h-11 rounded-control border-2 border-outline px-1 text-sm font-semibold [font-stretch:88%] hover:bg-enamel-soft aria-pressed:border-enamel aria-pressed:bg-enamel-soft forced-colors:aria-pressed:bg-[Highlight] forced-colors:aria-pressed:text-[HighlightText] forced-colors:aria-pressed:forced-color-adjust-none"
          >
            {statusText(status, meal, i18n)}
          </button>
        ))}
      </div>
      <ConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={fill(t.plan.skipTitle, { title: meal.title })}
        text={leftoversText(t.plan.skipWithLeftovers, leftovers, i18n, monday)}
        confirm={t.plan.skip}
        tone="danger"
        onConfirm={() => onMark("skipped", { removeLeftovers: true })}
      />
    </div>
  );
}

type RemoveProps = { meal: Meal; leftovers: When[]; monday: string; onRemove: (options: { withLeftovers: boolean }) => void };

/** Asks first, and names the leftovers that go with a dish. */
export function Remove({ meal, leftovers, monday, onRemove }: RemoveProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [isAsking, setIsAsking] = useState(false);
  const has = leftovers.length > 0;
  const text = [
    fill(t.plan.removeText, { day: dayName(meal.date, i18n) }),
    has && leftoversText(t.plan.removeWithLeftovers, leftovers, i18n, monday),
    meal.usedStock && t.plan.removeCooked,
  ];
  return (
    <>
      <button
        type="button"
        onClick={() => setIsAsking(true)}
        className="ml-auto flex min-h-11 items-center gap-2 rounded-control font-semibold text-danger"
      >
        <Trash2 className="size-5 shrink-0" aria-hidden="true" />
        {t.plan.remove}
      </button>
      <ConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={fill(t.plan.removeTitle, { title: meal.title })}
        text={text.filter(Boolean).join(" ")}
        confirm={has ? t.plan.removeAll : t.plan.remove}
        tone="danger"
        onConfirm={() => onRemove({ withLeftovers: has })}
      />
    </>
  );
}

type LeaveLinkProps = {
  href: string;
  isUnsaved: boolean;
  /** What drops the changes and goes there. */
  confirm: string;
  className?: string;
  children: ReactNode;
};

const TEXT_LINK = "inline-flex min-h-11 items-center font-semibold text-enamel underline underline-offset-4";

/** Leads out of the sheet, and asks before that drops what is not saved yet. */
export function LeaveLink({ href, isUnsaved, confirm, className = TEXT_LINK, children }: LeaveLinkProps) {
  const { t } = useI18n();
  const router = useRouter();
  const [isAsking, setIsAsking] = useState(false);
  return (
    <>
      <Link
        href={href}
        replace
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
