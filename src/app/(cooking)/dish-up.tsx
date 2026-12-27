"use client";

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { divideWeight } from "@/domain/cooking";
import { roundPortion, servingsOf } from "@/domain/dividing";
import { amountText } from "@/i18n/amount";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import { buttonClass } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { ShareBar } from "@/ui/share-bar";
import { TextField } from "@/ui/text-field";
import { portions } from "../(app)/plan/texts";
import { Hint } from "./hint";
import type { MealToCook } from "./load-dish";
import type { Marking } from "./use-marking";
import { readWeights, type Weights } from "./weights";

type DishUpProps = {
  /** Without one, the dish is divided into servings. */
  meal?: MealToCook;
  servings: number | null;
  recipeId: string;
  weights: Weights;
  onWeights: (weights: Weights) => void;
  /** Whether the meal is cooked yet. The button for it stands at the bottom, see ./cooking.tsx. */
  marking?: Marking;
};

/** The finished dish on the plates: by weight, or in servings as long as nobody has weighed it. */
export function DishUp({ meal, servings, recipeId, weights, onWeights, marking }: DishUpProps) {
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
    <div className="grid items-start gap-x-12 gap-y-7 @min-[44rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] desk:contents">
      <div className="grid gap-5 desk:self-start">
        <WeightField label={t.cooking.weight} hint={t.cooking.weightHint} {...field("total")} />
        <WeightField label={t.cooking.pot} hint={t.cooking.potHint} {...field("pot")} />
        {/* Always there, so that screen readers notice what appears in it. */}
        <p role="status" className="font-semibold empty:hidden">
          {grams !== null && weights.pot.trim() !== "" && fill(t.cooking.withoutPot, { weight: weightText(grams, i18n) })}
        </p>
      </div>
      <div className="grid gap-6 desk:col-start-2 desk:row-span-3 desk:row-start-1 desk:self-start">
        {marking && <Messages marking={marking} />}
        {meal ? <MealPlates meal={meal} grams={grams} /> : <ServingPlate servings={servings} grams={grams} />}
      </div>
    </div>
  );
}

/** What became of marking the meal, or why somebody should think twice. */
function Messages({ marking: { success, error, doubt, doubtId, messages } }: { marking: Marking }) {
  return (
    <div ref={messages} className="grid gap-3 empty:hidden *:scroll-mt-4 not-side:*:scroll-mb-36">
      {success && <FormMessage tone="success">{success}</FormMessage>}
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {doubt && <Hint id={doubtId}>{doubt}</Hint>}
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
  const weights = grams === null ? null : divideWeight(grams, plates.map(({ share }) => share));
  const rows = plates
    .map((plate, i) => ({ ...plate, isRest: plate.id === "leftover", weight: weights?.[i], servings: servingsOf(plate.share, servings) }))
    // Of what is left over, some points can come from rounding alone.
    .filter(({ isRest, weight, servings }) => !isRest || (weight === undefined ? servings > 0.05 : weight > 0));
  return (
    <Plates
      parts={rows.map(({ name, share, servings, isRest }) => ({
        name: isRest ? t.cooking.rest : name,
        amount: formatNumber(roundPortion(servings), locale, { maximumFractionDigits: 2 }),
        share,
        isRest,
      }))}
    >
      {rows.map(({ id, name, weight, servings }) => {
        const amount = portions(t.recipes.servings, servings, i18n);
        const perGuest = id === "guests" && guests > 1 && weight !== undefined && fill(t.cooking.perGuest, { weight: evenly(weight, guests, i18n) });
        return (
          <PlateRow
            key={id}
            name={name}
            amount={weight === undefined ? amount : weightText(weight, i18n)}
            details={weight === undefined ? undefined : [amount, perGuest].filter(Boolean).join(" · ")}
            isWeighed={weight !== undefined}
          />
        );
      })}
    </Plates>
  );
}

/** With more of them, one would be too narrow to be seen beside the others, which are one part then. */
const MAX_EQUAL_PARTS = 12;

/** One of the servings, as large as all the others. */
function ServingPlate({ servings, grams }: { servings: number; grams: number | null }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const all = plural(t.recipes.servings, servings, locale);
  const others = servings > MAX_EQUAL_PARTS ? [servings - 1] : Array.from({ length: servings - 1 }, () => 1);
  return (
    <Plates parts={[1, ...others].map((share, i) => ({ name: "", amount: "", share, isRest: i > 0 }))}>
      <PlateRow
        name={t.nutrition.perServing}
        amount={grams === null ? all : evenly(grams, servings, i18n)}
        details={grams === null ? undefined : all}
        isWeighed={grams !== null}
      />
    </Plates>
  );
}

/** How the dish is divided at a glance, and below it everybody with their part of it. */
function Plates({ parts, children }: { parts: ComponentProps<typeof ShareBar>["parts"]; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      {/* Everything in it stands in the rows as well. */}
      <div aria-hidden="true">
        <ShareBar parts={parts} />
      </div>
      <ul className="divide-y divide-line">{children}</ul>
    </div>
  );
}

/** Says so if the grams cannot be the same for everybody. */
function evenly(grams: number, count: number, i18n: I18n): string {
  const weight = weightText(Math.round(grams / count), i18n);
  return grams % count === 0 ? weight : fill(i18n.t.cooking.about, { weight });
}

type PlateRowProps = { name: string; amount: string; details?: string; isWeighed: boolean };

function PlateRow({ name, amount, details, isWeighed }: PlateRowProps) {
  return (
    <li className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 py-2.5">
      <span className="min-w-0">
        <span className="block text-row font-semibold">{name}</span>
        {details && <span className="block text-muted">{details}</span>}
      </span>
      <span className={isWeighed ? "text-[clamp(2rem,8cqi,3.5rem)] leading-tight font-bold tabular-nums" : "text-row font-semibold tabular-nums"}>
        {amount}
      </span>
    </li>
  );
}
