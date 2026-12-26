"use client";

import { useState } from "react";
import { readAmount, readLine } from "@/domain/ingredient-line";
import { GRAMS, type Quantity, toGrams, type Unit, UNITS } from "@/domain/units";
import type { FormState } from "@/forms/form-state";
import { amountText, writeAmount } from "@/i18n/amount";
import { useI18n } from "@/i18n/client";
import { fill, formatNumber } from "@/i18n/format";
import type { IngredientView } from "@/server/recipes";
import { PendingButton } from "@/ui/pending-button";
import { SelectField } from "@/ui/select-field";
import { TextField } from "@/ui/text-field";
import type { FoodOption } from "../../food-option";
import { gramsText } from "../../line-text";
import { FoodField } from "./food-field";

type LineFormProps = {
  line: IngredientView;
  food: FoodOption | null;
  onFood: (food: FoodOption | null) => void;
  canRename: boolean;
  state: FormState;
  isPending: boolean;
  onSubmit: (fields: Record<string, string>) => void;
  onOwnFood: (name: string) => void;
};

/** Food, amount and unit, filled in as far as the line says it, and a weight if nobody knows that yet. */
export function LineForm({ line, food, onFood, canRename, state, isPending, onSubmit, onOwnFood }: LineFormProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  // Only what stands in the line. A person sees it here and saves it, so it is no silent guess.
  const read = line.status === "unresolved" && !line.quantity ? readLine(line.originalLine) : line;
  const [quantity, setQuantity] = useState(writeAmount(read.quantity, locale));
  const [unit, setUnit] = useState<Unit | null>(read.unit);
  const [grams, setGrams] = useState("");
  const [originalLine, setOriginalLine] = useState(line.originalLine);
  const [isWeighing, setIsWeighing] = useState(false);
  const amount = readAmount(quantity) ?? null;
  const known = food && toGrams(amount, unit, food.portions);
  const needsWeight = food !== null && !isWithoutValues(food) && (isWeighing || known === null) && !isMetric(amount, unit);

  const message = state.error && t.errors[state.error];
  const wrong = state.fields ?? (state.error === "foodMissing" ? ["food"] : []);
  const errorAt = (name: string) => (wrong.includes(name) ? message : undefined);
  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (isPending) return;
        const fields = { originalLine, quantity, unit: unit ?? "", foodId: food?.id ?? "" };
        onSubmit(needsWeight ? { ...fields, grams } : fields);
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
          label={amount ? fill(t.review.weightOf, { amount: amountText(amount, unit, i18n) }) : t.review.weight}
          hint={amount ? t.review.weightHint : undefined}
          inputMode="decimal"
          autoComplete="off"
          maxLength={10}
          value={grams}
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
              onClick={() => {
                setGrams(formatNumber(known, locale, { useGrouping: false, maximumFractionDigits: 1 }));
                setIsWeighing(true);
              }}
              className="min-h-11 font-medium text-enamel underline-offset-4 hover:underline"
            >
              {t.review.changeWeight}
            </button>
          </p>
        )
      )}
      <PendingButton type="submit" pending={isPending}>
        {t.review.save}
      </PendingButton>
    </form>
  );
}

const isMetric = (amount: Quantity, unit: Unit | null) => amount !== null && GRAMS[unit ?? "stueck"] !== undefined;

/** Such as salt. However much of it there is, it adds nothing, so nobody has to weigh it. */
const isWithoutValues = ({ per100g }: FoodOption) => Object.values(per100g).every((value) => value === 0);
