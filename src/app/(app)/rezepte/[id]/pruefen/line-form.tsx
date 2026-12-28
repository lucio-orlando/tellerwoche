"use client";

import { useState } from "react";
import { readAmount, readLine } from "@/domain/ingredient-line";
import { hasNoValues } from "@/domain/nutrition";
import { GRAMS, type Quantity, toGrams, type Unit, UNITS } from "@/domain/units";
import type { FormState } from "@/forms/form-state";
import { amountText, isSingular, writeAmount } from "@/i18n/amount";
import { useI18n } from "@/i18n/client";
import { fill, formatNumber } from "@/i18n/format";
import type { IngredientView } from "@/server/recipes";
import { PendingButton } from "@/ui/pending-button";
import { SelectField } from "@/ui/select-field";
import { TextField } from "@/ui/text-field";
import { textLinkClass } from "@/ui/text-link";
import type { FoodOption } from "../../food-option";
import { gramsText } from "../../line-text";
import { FoodField } from "./food-field";

type LineFormProps = {
  line: IngredientView;
  food: FoodOption | null;
  onFood: (food: FoodOption | null) => void;
  canRename: boolean;
  isQuiet: boolean;
  state: FormState;
  isPending: boolean;
  onSubmit: (fields: Record<string, string>) => void;
  onOwnFood: (name: string) => void;
};

/** Food, amount and unit, filled in as far as the line says it, and a weight if nobody knows that yet. */
export function LineForm({ line, food, onFood, canRename, isQuiet, state, isPending, onSubmit, onOwnFood }: LineFormProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  // Only what stands in the line. A person sees it here and saves it, so it is no silent guess.
  const read = line.status === "unresolved" && !line.quantity ? readLine(line.originalLine) : line;
  const [quantity, setQuantity] = useState(writeAmount(read.quantity, locale));
  const [unit, setUnit] = useState<Unit | null>(read.unit);
  const [originalLine, setOriginalLine] = useState(line.originalLine);
  // A weight belongs to what was weighed: with another food, amount or unit, it is asked for again.
  const weighed = [food?.id, quantity, unit].join("|");
  const [weight, setWeight] = useState<{ weighed: string; grams: string }>();
  const grams = weight?.weighed === weighed ? weight.grams : undefined;
  const setGrams = (typed: string) => setWeight({ weighed, grams: typed });
  // The weight that the app has asked about. The second time, somebody has read the question.
  const [sent, setSent] = useState<string>();
  const amount = readAmount(quantity) ?? null;
  const known = food && toGrams(amount, unit, food.portions);
  const needsWeight = food !== null && !hasNoValues(food.per100g) && (grams !== undefined || known === null) && !isMetric(amount, unit);

  const message = state.error && fill(t.errors[state.error], state.facts ?? {});
  const wrong = state.fields ?? (state.error === "foodMissing" ? ["food"] : []);
  const errorAt = (name: string) => (wrong.includes(name) ? message : undefined);
  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (isPending) return;
        const fields = { originalLine, quantity, unit: unit ?? "", foodId: food?.id ?? "" };
        if (!needsWeight) return onSubmit(fields);
        const isWeightSure = state.error === "unusualWeight" && sent === `${weighed}|${grams}`;
        setSent(`${weighed}|${grams}`);
        onSubmit({ ...fields, grams: grams ?? "", ...(isWeightSure && { isWeightSure: "yes" }) });
      }}
    >
      {canRename && (
        <TextField
          label={t.review.line}
          autoComplete="off"
          maxLength={500}
          value={originalLine}
          onChange={(event) => setOriginalLine(event.target.value)}
        />
      )}
      <FoodField
        label={t.review.food}
        initialQuery={food?.name ?? readLine(line.originalLine).name}
        food={food}
        onChange={onFood}
        onOwnFood={onOwnFood}
        error={errorAt("food")}
      />
      <div className="grid grid-cols-2 items-start gap-4">
        <TextField
          label={t.review.amount}
          required={false}
          autoComplete="off"
          maxLength={20}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          error={errorAt("quantity")}
        />
        <SelectField
          label={t.review.unit}
          // A bare number means pieces.
          value={unit ?? "stueck"}
          onChange={(event) => setUnit(event.target.value as Unit)}
          options={UNITS.map((value) => ({ value, label: t.units[value].other }))}
        />
      </div>
      {needsWeight ? (
        <TextField
          label={amount ? fill(t.review.weightOf[isSingular(amount, i18n.locale) ? "one" : "other"], { amount: amountText(amount, unit, i18n) }) : t.review.weight}
          hint={amount ? t.review.weightHint : undefined}
          inputMode="decimal"
          autoComplete="off"
          maxLength={10}
          value={grams ?? ""}
          onChange={(event) => setGrams(event.target.value)}
          error={errorAt("grams")}
        />
      ) : (
        known !== null &&
        !isMetric(amount, unit) && (
          <p className="flex flex-wrap items-center gap-x-4 text-muted">
            {fill(t.review.weighs, { amount: gramsText(known, i18n) })}
            <button
              type="button"
              onClick={() => setGrams(formatNumber(known, locale, { useGrouping: false, maximumFractionDigits: 1 }))}
              className={textLinkClass}
            >
              {t.review.changeWeight}
            </button>
          </p>
        )
      )}
      <PendingButton type="submit" variant={isQuiet ? "secondary" : "primary"} pending={isPending}>
        {t.review.save}
      </PendingButton>
    </form>
  );
}

const isMetric = (amount: Quantity, unit: Unit | null) => amount !== null && GRAMS[unit ?? "stueck"] !== undefined;
