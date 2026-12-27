"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useId } from "react";
import { giveShare, leaveTable, servingsOf, sitDown, type Split } from "@/domain/dividing";
import { kcalOfGrams, kcalOfServings } from "@/domain/nutrition";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { dayProps } from "@/ui/day";
import { boxClass } from "@/ui/field";
import { ShareBar } from "@/ui/share-bar";
import { Stepper } from "@/ui/stepper";
import { TextField } from "@/ui/text-field";
import { type Figures, type FoodPlan, goalsOf, type LeftoverPlan, type NotePlan, type Plan, possibleGrams, type RecipePlan } from "./draft";
import { type EaterRow, EaterRows } from "./eater-rows";
import {
  cook, divideAutomatically, divideByHand, invite, leastToCook, leftoverOf, movePortion, nextPortion, plannedServings, reservedOf, splitOf, takesFromOthers,
  toggleEater,
} from "./table";
import { doubtsText, known, nameOf, portions, servingsText, whole } from "./texts";
import type { Person } from "./week-data";

type FieldsProps<T extends Plan> = {
  plan: T;
  day: { date: string; today: string };
  /** What the portions are reckoned with. */
  figures: Figures;
  people: Person[];
  isPast: boolean;
  isLocked: boolean;
  onChange: (plan: T) => void;
};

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

/** Such as "1.25 Portionen · 780 kcal", and no line begins with the dot. Without the energy where somebody's day is hidden. */
function usePortionText({ kcal: kcalPerServing, missing }: Figures) {
  const i18n = useI18n();
  const { t } = i18n;
  return (person: Person, share: number, cooked: number) => {
    const servings = servingsOf(share, cooked);
    const kcal = person.goals && kcalPerServing !== null && known(kcalOfServings(kcalPerServing, servings), missing === 0, i18n);
    return [portions(t.recipes.servings, servings, i18n), kcal && fill(t.goals.amounts.kcal, { amount: kcal })].filter(Boolean).join("\u00a0· ");
  };
}

const MAX_GUESTS = 50;
const MAX_COOKED = 200;
/** Of a serving. It comes from rounding. */
const NEARLY_NOTHING = 0.05;

function RecipeFields({ plan, day, figures, people, isPast, isLocked, onChange }: FieldsProps<RecipePlan>) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { recipe, table } = plan;
  const { eaters, guests, cooked, byHand } = table;
  const reserved = reservedOf(table);
  const portionText = usePortionText(figures);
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
    const steps = isLocked
      ? undefined
      : { onLess: step(person.id, -1), onMore: step(person.id, 1), isMoreFromOthers: takesFromOthers(split, person.id, cooked, reserved) };
    return { person, isEating, portion: portionText(person, split.shares[person.id] ?? 0, cooked), steps };
  });
  const left = servingsOf(leftoverOf(table, goals), cooked);
  const least = leastToCook(table);
  // The app has nothing to divide for a single person or for guests alone.
  const isDivided = eaters.length > 1;
  const divided = () => {
    if (isLocked || !(isDivided || byHand)) return null;
    if (byHand) return <TextButton onClick={() => change(divideAutomatically(table))}>{t.plan.divideAgain}</TextButton>;
    if (!split) return <TextButton onClick={() => change(divideByHand(table))}>{t.plan.divideByHand}</TextButton>;
    return <span className="text-sm text-muted">{t.plan.automatic}</span>;
  };
  return (
    <div className="grid gap-3">
      {!isLocked && (
        <div className="grid gap-2">
          <Amount label={isPast ? t.plan.cooked : t.plan.cook} hint={recipe.servings ? plural(t.plan.recipeFor, recipe.servings, locale) : undefined}>
            <Stepper
              value={whole(cooked, i18n)}
              less={t.plan.cookLess}
              more={t.plan.cookMore}
              onLess={cooked > least ? () => change(cook(table, Math.max(least, Math.ceil(cooked) - 1))) : undefined}
              onMore={cooked < MAX_COOKED ? () => change(cook(table, Math.max(least, Math.floor(cooked) + 1))) : undefined}
            />
          </Amount>
          <Division split={split} cooked={cooked} people={people} day={day} />
        </div>
      )}
      <EaterRows rows={rows} isPast={isPast} onToggle={isLocked ? undefined : (id) => change(toggleEater(table, id))} aside={divided()}>
        {!isLocked && (
          <Amount label={t.plan.guests} said={split && guests > 0 ? portions(t.recipes.servings, servingsOf(split.guestShare, cooked), i18n) : undefined}>
            <Stepper
              value={String(guests)}
              less={t.plan.fewerGuests}
              more={t.plan.moreGuests}
              onLess={guests > 0 ? () => change(invite(table, guests - 1)) : undefined}
              onMore={guests < MAX_GUESTS ? () => change(invite(table, guests + 1)) : undefined}
            />
          </Amount>
        )}
      </EaterRows>
      <Doubts {...figures} />
      {!isLocked && <Remains servings={left} planned={plannedServings(table)} isFromOthers={rows.some(({ steps }) => steps?.isMoreFromOthers)} />}
    </div>
  );
}

type DivisionProps = Pick<FieldsProps<Plan>, "people" | "day"> & {
  /** Null if only the server can tell. */
  split: Split | null;
  cooked: number;
  /** What is no longer there: it is eaten, or planned as another leftover. */
  gone?: number;
};

/** How the dish is divided, in the colour of its day. The rows below say the same to a screen reader. What stands there instead is as high, so that nothing jumps. */
function Division({ split, cooked, people, day, gone = 0 }: DivisionProps) {
  const i18n = useI18n();
  const { t } = i18n;
  if (!split) return <p className="flex min-h-15.5 items-center text-sm text-muted">{t.plan.dividedLater}</p>;
  const eaters = people.flatMap((person) => {
    const share = split.shares[person.id];
    return share === undefined ? [] : { name: nameOf(person, i18n), share };
  });
  const parts = [...eaters, { name: t.plan.guests, share: split.guestShare }, { name: t.plan.rest, share: split.leftoverShare - gone, isRest: true }]
    .map((part) => ({ ...part, servings: servingsOf(part.share, cooked) }))
    .filter(({ servings }) => servings > NEARLY_NOTHING);
  return (
    <div {...dayProps(day.date, day.today)} aria-hidden="true">
      <ShareBar parts={parts.map(({ servings, ...part }) => ({ ...part, amount: servingsText(servings, i18n) }))} />
    </div>
  );
}

function LeftoverFields({ plan, day, figures, people, isPast, isLocked, onChange }: FieldsProps<LeftoverPlan>) {
  const { split, reserved } = plan;
  const { servingsToCook: cooked } = plan.source;
  const portionText = usePortionText(figures);
  const change = (next: Split) => onChange({ ...plan, split: next });
  const step = (personId: string, direction: 1 | -1) => {
    const share = nextPortion(split, personId, cooked, direction, reserved);
    return share === null ? undefined : () => change(giveShare(split, personId, share, reserved));
  };
  const rows = people.map((person): EaterRow => {
    const share = split.shares[person.id];
    if (share === undefined) return { person, isEating: false };
    const steps = isLocked
      ? undefined
      : { onLess: step(person.id, -1), onMore: step(person.id, 1), isMoreFromOthers: takesFromOthers(split, person.id, cooked, reserved) };
    return { person, isEating: true, portion: portionText(person, share, cooked), steps };
  });
  const toggle = (id: string) => change(id in split.shares ? leaveTable(split, id) : sitDown(split, id, cooked, reserved));
  return (
    <div className="grid gap-4">
      <Division split={split} cooked={cooked} people={people} day={day} gone={reserved} />
      <EaterRows rows={rows} isPast={isPast} onToggle={isLocked ? undefined : toggle} />
      <Doubts {...figures} />
      {!isLocked && (
        <Remains servings={servingsOf(split.leftoverShare - reserved, cooked)} isFromOthers={rows.some(({ steps }) => steps?.isMoreFromOthers)} />
      )}
    </div>
  );
}

function FoodFields({ plan, figures, people, isPast, isLocked, onChange }: FieldsProps<FoodPlan>) {
  const i18n = useI18n();
  const { t } = i18n;
  const { grams, usualGrams } = plan;
  const change = (next: typeof grams) => onChange({ ...plan, grams: next });
  const toggle = (id: string) => {
    const { [id]: typed, ...others } = grams;
    change(typed === undefined ? { ...grams, [id]: usualGrams } : others);
  };
  const rows = people.map((person): EaterRow => {
    const typed = grams[person.id];
    if (typed === undefined) return { person, isEating: false };
    const weight = possibleGrams(typed);
    return {
      person,
      isEating: true,
      portion:
        person.goals && weight !== null && figures.kcal !== null
          ? fill(t.goals.amounts.kcal, { amount: whole(kcalOfGrams(figures.kcal, weight), i18n) })
          : undefined,
      field: (
        <GramsField label={fill(t.plan.gramsFor, { name: person.name })} value={typed} isLocked={isLocked} onChange={(value) => change({ ...grams, [person.id]: value })} />
      ),
    };
  });
  return <EaterRows rows={rows} isPast={isPast} onToggle={isLocked ? undefined : toggle} />;
}

function GramsField({ label, value, isLocked, onChange }: { label: string; value: string; isLocked: boolean; onChange: (value: string) => void }) {
  return (
    <div className={`${boxClass} ml-auto w-28 shrink-0`}>
      <input
        aria-label={label}
        inputMode="decimal"
        autoComplete="off"
        maxLength={12}
        readOnly={isLocked}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => event.target.select()}
        className="min-h-11 w-full min-w-0 self-stretch bg-transparent pl-3 text-right text-row tabular-nums outline-none"
      />
      <span className="pr-3 pl-1.5 text-muted" aria-hidden="true">
        g
      </span>
    </div>
  );
}

function NoteFields({ plan, people, isPast, isLocked, onChange }: FieldsProps<NotePlan>) {
  const { t } = useI18n();
  const { text, eaters } = plan;
  const toggle = (id: string) =>
    onChange({ ...plan, eaters: eaters.includes(id) ? eaters.filter((eater) => eater !== id) : [...eaters, id] });
  return (
    <div className="grid gap-5">
      {!isLocked && (
        <TextField
          label={isPast ? t.plan.whatPast : t.plan.noteText}
          hint={t.plan.noteHint}
          required={false}
          autoComplete="off"
          maxLength={200}
          value={text}
          onChange={(event) => onChange({ ...plan, text: event.target.value })}
        />
      )}
      <EaterRows
        rows={people.map((person) => ({ person, isEating: eaters.includes(person.id) }))}
        isPast={isPast}
        onToggle={isLocked ? undefined : toggle}
      />
    </div>
  );
}

type AmountProps = {
  label: string;
  hint?: string;
  /** What only the bar shows. */
  said?: string;
  children: ReactNode;
};

function Amount({ label, hint, said, children }: AmountProps) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex grow flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <span className={`min-w-0 grow text-balance ${hint ? "basis-36" : "basis-[min-content]"}`}>
        <span id={id} className="block text-row leading-[1.2] font-semibold">
          {label}
        </span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
      {said && <span className="sr-only">{said}</span>}
      <div className="ml-auto">{children}</div>
    </div>
  );
}

type RemainsProps = { servings: number; planned?: number; isFromOthers: boolean };

/** Always there, so that nothing jumps when something is left over. */
function Remains({ servings, planned = 0, isFromOthers }: RemainsProps) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <p aria-live="polite">
      {servings > NEARLY_NOTHING ? portions(t.plan.remains, servings, i18n) : t.plan.remainsNothing}
      {planned > 0 && <span className="block text-sm text-muted">{portions(t.plan.remainsPlanned, planned, i18n)}</span>}
      {isFromOthers && <span className="block text-sm text-muted">{t.plan.fromOthers}</span>}
    </p>
  );
}

/** Why the energy of the portions is not the whole truth. */
function Doubts(facts: { missing: number; uncertain: number }) {
  const text = doubtsText(facts, useI18n());
  return text && <p className="text-sm font-medium">{text}</p>;
}

type TextButtonProps = {
  onClick: () => void;
  /** For one that opens and closes what stands below it. */
  isExpanded?: boolean;
  children: ReactNode;
};

export function TextButton({ onClick, isExpanded, children }: TextButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={isExpanded}
      className="group inline-flex min-h-11 items-center gap-1 rounded-tag text-left font-semibold text-ink underline underline-offset-4 in-data-day:text-on-day"
    >
      {children}
      {isExpanded !== undefined && <ChevronDown className="size-5 shrink-0 group-aria-expanded:rotate-180" aria-hidden="true" />}
    </button>
  );
}
