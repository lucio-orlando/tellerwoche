"use client";

import { Ban, CalendarClock, CalendarDays, Check, Replace, Trash2 } from "lucide-react";
import { useState } from "react";
import type { MealStatus } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { Menu, type MenuItem } from "@/ui/menu";
import { leftoversText, type Marking, useMarking } from "./meal-actions";
import { dayName } from "./week-data";

type MealMenuProps = Marking & {
  /** Then it is marked in sight, see `StatusField`. */
  isPast: boolean;
  /** Something is on its way, also if it was not chosen here. */
  isPending: boolean;
  onChangeWhen: () => void;
  /** Undefined for a leftover, which cannot become something else. */
  onChooseAgain?: () => void;
  onRemove: (options: { withLeftovers: boolean }) => void;
};

/** What somebody seldom does with a stored meal. */
export function MealMenu({ isPast, isPending, onChangeWhen, onChooseAgain, onRemove, ...marking }: MealMenuProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { mark, question } = useMarking(marking);
  const [isAsking, setIsAsking] = useState(false);
  const { meal, leftovers, monday } = marking;
  const marks: Record<MealStatus, Omit<MenuItem, "onChoose">> = {
    planned: { label: t.plan.mark.planned, icon: CalendarClock },
    cooked: { label: meal.type === "recipe" ? t.plan.mark.cooked : t.plan.mark.eaten, icon: Check },
    skipped: { label: t.plan.skip, icon: Ban },
  };
  const statuses = isPast ? [] : (["planned", "cooked", "skipped"] as const).filter((status) => status !== meal.status);
  const items: MenuItem[] = [
    { label: t.plan.changeWhen, icon: CalendarDays, onChoose: onChangeWhen },
    ...(onChooseAgain ? [{ label: t.plan.chooseAgain, icon: Replace, onChoose: onChooseAgain }] : []),
    ...statuses.map((status) => ({ ...marks[status], onChoose: () => mark(status) })),
    { label: t.plan.remove, icon: Trash2, isDanger: true, onChoose: () => setIsAsking(true) },
  ];
  const has = leftovers.length > 0;
  const text = [
    fill(t.plan.removeText, { day: dayName(meal.date, i18n) }),
    has && leftoversText(t.plan.removeWithLeftovers, leftovers, i18n, monday),
    meal.usedStock && t.plan.removeCooked,
  ];
  return (
    <>
      <Menu label={t.plan.menu} items={items} isPending={isPending} />
      {question}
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
