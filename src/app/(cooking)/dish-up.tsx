"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { divideWeight } from "@/domain/cooking";
import { servingsOf } from "@/domain/dividing";
import { WHOLE } from "@/domain/portions";
import { useFocusOnAnswer } from "@/forms/action-form";
import { useTimedAction } from "@/forms/use-timed-action";
import { amountText } from "@/i18n/amount";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { buttonClass } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { TextField } from "@/ui/text-field";
import { portions } from "../(app)/plan/texts";
import { type CookedState, markCookedAction } from "./actions";
import { LeaveLink } from "./leave-link";
import type { MealToCook } from "./load-dish";
import { Rim } from "./rim";
import { readWeights, type Weights } from "./weights";

type DishUpProps = {
  /** Without one, the dish is divided into servings. */
  meal?: MealToCook;
  servings: number | null;
  recipeId: string;
  weights: Weights;
  onWeights: (weights: Weights) => void;
  /** Somebody has taken the meal out of the plan. */
  isGone: boolean;
};

/** The finished dish on the plates: by weight, or in servings as long as nobody has weighed it. */
export function DishUp({ meal, servings, recipeId, weights, onWeights, isGone }: DishUpProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { grams, wrong } = readWeights(weights);
  const field = (name: keyof Weights) => ({
    value: weights[name],
    error: wrong?.field === name ? t.cooking[wrong.problem] : undefined,
    onChange: (value: string) => onWeights({ ...weights, [name]: value }),
  });
  if (servings === null) {
    return (
      <div className="grid justify-items-start gap-5">
        <p>{t.cooking.notDivided}</p>
        <Link href={`/rezepte/${recipeId}/pruefen`} className={buttonClass()}>
          {t.plan.enterServings}
        </Link>
      </div>
    );
  }
  return (
    <div className="grid items-start gap-x-12 gap-y-7 @min-[44rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="grid gap-5">
        <WeightField label={t.cooking.weight} hint={t.cooking.weightHint} {...field("total")} />
        <WeightField label={t.cooking.pot} hint={t.cooking.potHint} {...field("pot")} />
        {/* Always there, so that screen readers notice what appears in it. */}
        <p role="status" className="font-semibold empty:hidden">
          {grams !== null && weights.pot.trim() !== "" && fill(t.cooking.withoutPot, { weight: weightText(grams, i18n) })}
        </p>
      </div>
      <div className="grid gap-6">
        <ul className="divide-y-2 divide-ground">{meal ? <MealPlates meal={meal} grams={grams} /> : <ServingPlate servings={servings} grams={grams} />}</ul>
        {meal ? (
          <MarkCooked meal={meal} isGone={isGone} />
        ) : (
          <LeaveLink className={buttonClass("secondary")}>{t.review.back}</LeaveLink>
        )}
      </div>
    </div>
  );
}

type WeightFieldProps = { label: string; hint: string; value: string; error?: string; onChange: (value: string) => void };

function WeightField({ onChange, ...field }: WeightFieldProps) {
  return (
    <TextField
      {...field}
      required={false}
      inputMode="numeric"
      autoComplete="off"
      maxLength={9}
      onChange={(event) => onChange(event.target.value)}
      end={
        <span className="pr-3.5 text-muted" aria-hidden="true">
          g
        </span>
      }
    />
  );
}

const weightText = (grams: number, i18n: I18n) => amountText({ min: grams, max: grams }, "g", i18n);

/** One for everybody at the table, the guests together, and what stays in the pot. */
function MealPlates({ meal, grams }: { meal: MealToCook; grams: number | null }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { eaters, guests, guestShare, leftoverShare, servings } = meal;
  const plates = [
    ...eaters,
    ...(guests > 0 ? [{ id: "guests", name: plural(t.week.guests, guests, locale), share: guestShare }] : []),
    { id: "leftover", name: t.cooking.leftOver, share: leftoverShare },
  ];
  const shares = plates.map(({ share }) => share);
  const weights = grams === null ? null : divideWeight(grams, shares);
  return plates.map(({ id, name, share }, i) => {
    const weight = weights?.[i];
    // Of what is left over, some points can come from rounding alone.
    if (id === "leftover" && (weight === undefined ? servingsOf(share, servings) <= 0.05 : weight === 0)) return null;
    const amount = portions(t.recipes.servings, servingsOf(share, servings), i18n);
    const perGuest = id === "guests" && guests > 1 && weight !== undefined && fill(t.cooking.perGuest, { weight: evenly(weight, guests, i18n) });
    return (
      <PlateRow
        key={id}
        rim={{ parts: shares, isFilled: (part) => part === i }}
        name={name}
        amount={weight === undefined ? amount : weightText(weight, i18n)}
        details={weight === undefined ? undefined : [amount, perGuest].filter(Boolean).join(" · ")}
        isWeighed={weight !== undefined}
      />
    );
  });
}

function ServingPlate({ servings, grams }: { servings: number; grams: number | null }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const all = plural(t.recipes.servings, servings, locale);
  return (
    <PlateRow
      rim={{ parts: [1, servings - 1], isFilled: (part) => part === 0 }}
      name={t.nutrition.perServing}
      amount={grams === null ? all : evenly(grams, servings, i18n)}
      details={grams === null ? undefined : all}
      isWeighed={grams !== null}
    />
  );
}

/** Says so if the grams cannot be the same for everybody. */
function evenly(grams: number, count: number, i18n: I18n): string {
  const weight = weightText(Math.round(grams / count), i18n);
  return grams % count === 0 ? weight : fill(i18n.t.cooking.about, { weight });
}

type PlateRowProps = {
  /** Which part of the dish it is. */
  rim: { parts: number[]; isFilled: (part: number) => boolean };
  name: string;
  amount: string;
  details?: string;
  isWeighed: boolean;
};

function PlateRow({ rim, name, amount, details, isWeighed }: PlateRowProps) {
  return (
    <li className="flex items-center gap-4 py-3.5">
      <Rim {...rim} className="size-14 shrink-0 rounded-full bg-plate p-0.5 text-rim @max-[16rem]:hidden" />
      <div className="flex min-w-0 grow flex-wrap items-center justify-between gap-x-4">
        <span className="min-w-0">
          <span className="block text-lg font-semibold">{name}</span>
          {details && <span className="block text-muted">{details}</span>}
        </span>
        <span className={isWeighed ? "text-[clamp(2rem,8cqi,3.5rem)] leading-tight font-bold tabular-nums [font-stretch:88%]" : "text-lg font-semibold tabular-nums"}>
          {amount}
        </span>
      </div>
    </li>
  );
}

type Answer = CookedState & { version?: number };

/** What the plan says about the meal now, and the button for it to say that it is cooked. */
function MarkCooked({ meal, isGone: isMissing }: { meal: MealToCook; isGone: boolean }) {
  const { t } = useI18n();
  const [state, setState] = useState<Answer>({});
  const [isBusy, setIsBusy] = useState(false);
  const timed = useTimedAction();
  const answer = useFocusOnAnswer<HTMLDivElement>(state);
  const { id, version, status, otherDay } = meal;
  const mark = async () => {
    setIsBusy(true);
    const next: CookedState | "leaving" = await timed(markCookedAction, { id, version: String(version) });
    if (next === "leaving") return;
    setIsBusy(false);
    setState({ ...next, version });
  };
  const { success, error } = state;
  // As soon as there is a newer version, that one counts, as somebody may have taken it back.
  const isCooked = status === "cooked" || (success !== undefined && state.version === version);
  const isGone = isMissing || error === "mealGone";
  if (isCooked || isGone) {
    const cooked = meal.usedStock || state.usedStock ? fill(t.plan.done.usedStock, { done: t.cooking.isCooked }) : t.cooking.isCooked;
    return (
      <div ref={answer} className="grid gap-3">
        {isCooked ? <FormMessage tone="success">{cooked}</FormMessage> : <FormMessage tone="error">{t.cooking.gone}</FormMessage>}
        <LeaveLink className={buttonClass()}>{t.cooking.toWeek}</LeaveLink>
      </div>
    );
  }
  const isSkipped = status === "skipped";
  const doubt = [isSkipped && t.cooking.skipped, otherDay && fill(t.cooking.otherDay, { day: otherDay })].filter(Boolean).join(" ");
  return (
    <div ref={answer} className="grid gap-3">
      {error && <FormMessage tone="error">{error === "mealChanged" ? t.cooking.changed : t.errors[error]}</FormMessage>}
      {doubt && <p className="rounded-control bg-ground px-3.5 py-2.5">{doubt}</p>}
      <PendingButton pending={isBusy} onClick={() => void mark()}>
        <Check className="size-5 shrink-0" aria-hidden="true" />
        {doubt ? t.cooking.markAnyway : t.week.cooked}
      </PendingButton>
    </div>
  );
}
