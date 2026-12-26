"use client";

import { type ReactNode, useId } from "react";
import { giveShare, leaveTable, servingsOf, sitDown, type Split } from "@/domain/dividing";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { boxClass } from "@/ui/field";
import { Stepper } from "@/ui/stepper";
import { TextArea } from "@/ui/text-area";
import { type FoodPlan, goalsOf, type LeftoverPlan, type NotePlan, type Plan, type RecipePlan } from "./draft";
import { type EaterRow, EaterRows } from "./eater-rows";
import { cook, divideByHand, invite, leftoverOf, movePortion, nextPortion, splitOf, toggleEater } from "./table";
import { known, portions, whole } from "./texts";
import type { Person } from "./week-data";

type FieldsProps<T extends Plan> = { plan: T; people: Person[]; isLocked: boolean; onChange: (plan: T) => void };

/** Who eats how much of what is planned. */
export function PlanFields({ plan, ...props }: FieldsProps<Plan>) {
  switch (plan.type) {
    case "recipe":
      return <RecipeFields plan={plan} {...props} />;
    case "leftover":
      return <LeftoverFields plan={plan} {...props} />;
    case "food":
      return <FoodFields plan={plan} {...props} />;
    case "note":
      return <NoteFields plan={plan} {...props} />;
  }
}

/** Such as "1¼ Portionen · 780 kcal". Without the energy where somebody's day is hidden. */
function usePortionText({ kcalPerServing, missing }: { kcalPerServing: number | null; missing: number }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (person: Person, share: number, cooked: number) => {
    const servings = servingsOf(share, cooked);
    const kcal = person.goals && kcalPerServing !== null && known(servings * kcalPerServing, missing === 0, i18n);
    return [portions(t.recipes.servings, servings, i18n), kcal && fill(t.goals.amounts.kcal, { amount: kcal })].filter(Boolean).join(" · ");
  };
}

const MAX_GUESTS = 50;
const MAX_COOKED = 200;

function RecipeFields({ plan, people, isLocked, onChange }: FieldsProps<RecipePlan>) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { recipe, table } = plan;
  const { eaters, guests, cooked, byHand, reserved = 0 } = table;
  const portionText = usePortionText(recipe);
  const goals = goalsOf(people);
  const split = splitOf(table, goals);
  const change = (next: typeof table) => onChange({ ...plan, table: next });
  const step = (personId: string, direction: 1 | -1) => {
    const isPossible = split && nextPortion(split, personId, cooked, direction, reserved) !== null;
    return isPossible ? () => change(movePortion(table, personId, direction, goals)) : undefined;
  };
  const rows = people.map((person): EaterRow => {
    const isEating = eaters.includes(person.id);
    if (!isEating || !split) return { person, isEating };
    const steps = isLocked ? undefined : { onLess: step(person.id, -1), onMore: step(person.id, 1) };
    return { person, isEating, portion: portionText(person, split.shares[person.id] ?? 0, cooked), steps };
  });
  const left = servingsOf(leftoverOf(table, goals), cooked);
  // The app has nothing to divide for a single person or for guests alone.
  const isDivided = eaters.length > 1;
  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        <EaterRows rows={rows} onToggle={isLocked ? undefined : (id) => change(toggleEater(table, id))} />
        {(isDivided || byHand) && !isLocked && (
          <div className="flex min-h-11 flex-wrap items-center gap-x-3 text-sm">
            {byHand ? (
              <>
                <span className="text-muted">{t.plan.byHand}</span>
                <TextButton onClick={() => change({ ...table, byHand: null })}>{t.plan.divideAgain}</TextButton>
              </>
            ) : split ? (
              <span className="text-muted">{t.plan.automatic}</span>
            ) : (
              <>
                <span className="text-muted">{t.plan.dividedLater}</span>
                <TextButton onClick={() => change(divideByHand(table))}>{t.plan.divideByHand}</TextButton>
              </>
            )}
          </div>
        )}
      </div>
      {!isLocked && (
        <div className="grid gap-3 border-t-2 border-ground pt-4">
          <Amount label={t.plan.guests}>
            <Stepper
              value={String(guests)}
              less={t.plan.fewerGuests}
              more={t.plan.moreGuests}
              onLess={guests > 0 ? () => change(invite(table, guests - 1)) : undefined}
              onMore={guests < MAX_GUESTS ? () => change(invite(table, guests + 1)) : undefined}
            />
          </Amount>
          <Amount label={t.plan.cook} hint={recipe.servings ? plural(t.plan.recipeFor, recipe.servings, locale) : undefined}>
            <Stepper
              value={whole(cooked, i18n)}
              less={t.plan.cookLess}
              more={t.plan.cookMore}
              onLess={cooked > 1 ? () => change(cook(table, Math.max(1, Math.ceil(cooked) - 1))) : undefined}
              onMore={cooked < MAX_COOKED ? () => change(cook(table, Math.floor(cooked) + 1)) : undefined}
            />
          </Amount>
          <Remains servings={left} planned={servingsOf(reserved, cooked)} />
        </div>
      )}
    </div>
  );
}

function LeftoverFields({ plan, people, isLocked, onChange }: FieldsProps<LeftoverPlan>) {
  const { source, split, reserved } = plan;
  const { servingsToCook: cooked } = source;
  const portionText = usePortionText(source);
  const change = (next: Split) => onChange({ ...plan, split: next });
  const step = (personId: string, direction: 1 | -1) => {
    const share = nextPortion(split, personId, cooked, direction, reserved);
    return share === null ? undefined : () => change(giveShare(split, personId, share, reserved));
  };
  const rows = people.map((person): EaterRow => {
    const share = split.shares[person.id];
    if (share === undefined) return { person, isEating: false };
    const steps = isLocked ? undefined : { onLess: step(person.id, -1), onMore: step(person.id, 1) };
    return { person, isEating: true, portion: portionText(person, share, cooked), steps };
  });
  const toggle = (id: string) => change(id in split.shares ? leaveTable(split, id) : sitDown(split, id, cooked, reserved));
  return (
    <div className="grid gap-4">
      <EaterRows rows={rows} onToggle={isLocked ? undefined : toggle} />
      {!isLocked && <Remains servings={servingsOf(split.leftoverShare - reserved, cooked)} />}
    </div>
  );
}

function FoodFields({ plan, people, isLocked, onChange }: FieldsProps<FoodPlan>) {
  const i18n = useI18n();
  const { t } = i18n;
  const { food, grams, usualGrams } = plan;
  const change = (next: typeof grams) => onChange({ ...plan, grams: next });
  const toggle = (id: string) => {
    const { [id]: typed, ...others } = grams;
    change(typed === undefined ? { ...grams, [id]: usualGrams } : others);
  };
  const rows = people.map((person): EaterRow => {
    const typed = grams[person.id];
    if (typed === undefined) return { person, isEating: false };
    const kcal = (Number(typed.replace(",", ".")) * food.kcalPer100g) / 100;
    return {
      person,
      isEating: true,
      portion: person.goals && Number.isFinite(kcal) ? fill(t.goals.amounts.kcal, { amount: whole(kcal, i18n) }) : undefined,
      field: (
        <GramsField label={fill(t.plan.gramsFor, { name: person.name })} value={typed} isLocked={isLocked} onChange={(value) => change({ ...grams, [person.id]: value })} />
      ),
    };
  });
  return <EaterRows rows={rows} onToggle={isLocked ? undefined : toggle} />;
}

function GramsField({ label, value, isLocked, onChange }: { label: string; value: string; isLocked: boolean; onChange: (value: string) => void }) {
  return (
    <div className={`${boxClass} w-28 shrink-0`}>
      <input
        aria-label={label}
        inputMode="decimal"
        autoComplete="off"
        maxLength={7}
        readOnly={isLocked}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => event.target.select()}
        className="min-h-11 w-full min-w-0 bg-transparent pl-3 text-right tabular-nums outline-none"
      />
      <span className="pr-3 pl-1.5 text-muted" aria-hidden="true">
        g
      </span>
    </div>
  );
}

function NoteFields({ plan, people, isLocked, onChange }: FieldsProps<NotePlan>) {
  const { t } = useI18n();
  const { text, eaters } = plan;
  const toggle = (id: string) =>
    onChange({ ...plan, eaters: eaters.includes(id) ? eaters.filter((eater) => eater !== id) : [...eaters, id] });
  return (
    <div className="grid gap-5">
      {!isLocked && (
        <TextArea
          label={t.plan.noteText}
          hint={t.plan.noteHint}
          required={false}
          rows={2}
          maxLength={200}
          value={text}
          onChange={(event) => onChange({ ...plan, text: event.target.value })}
        />
      )}
      <EaterRows rows={people.map((person) => ({ person, isEating: eaters.includes(person.id) }))} onToggle={isLocked ? undefined : toggle} />
    </div>
  );
}

function Amount({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex items-center justify-between gap-3">
      <span>
        <span id={id} className="block font-semibold">
          {label}
        </span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

/** Always there, so that nothing jumps when something is left over. */
function Remains({ servings, planned = 0 }: { servings: number; planned?: number }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <p aria-live="polite" className="rounded-control bg-ground px-3.5 py-2.5">
      {servings > 0.05 ? portions(t.plan.remains, servings, i18n) : t.plan.remainsNothing}
      {planned > 0 && <span className="block text-sm text-muted">{portions(t.plan.remainsPlanned, planned, i18n)}</span>}
    </p>
  );
}

export function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="min-h-11 rounded-control text-left font-semibold text-enamel underline underline-offset-4">
      {children}
    </button>
  );
}
