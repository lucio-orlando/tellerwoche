import type { ChangeEvent } from "react";
import type { Section } from "@/domain/food";
import { type Macros, NUTRIENTS } from "@/domain/nutrition";
import { type Extras, EXTRAS } from "@/domain/strengths";
import type { Answer } from "@/forms/food-values";
import { decimalNumber } from "@/forms/typed-number";
import { useI18n } from "@/i18n/client";
import type { Locale } from "@/i18n/locale";
import { fill, formatNumber } from "@/i18n/format";
import { SelectField } from "@/ui/select-field";
import { TextField } from "@/ui/text-field";
import { ProduceField } from "../produce-field";
import { useSections } from "../sections";

type Value = keyof Macros | keyof Extras;
/** As it is typed. */
export type OwnFood = { name: string; section: Section; per100g: Record<Value, string>; isProduce: Answer };

/** Known values as somebody would type them. An unknown one stays empty. */
export const typedValues = (per100g: Partial<Macros>, extras: Extras, locale: Locale): OwnFood["per100g"] => {
  const write = (value: number | null | undefined) => (value === undefined || value === null ? "" : formatNumber(value, locale, { useGrouping: false }));
  return {
    kcal: write(per100g.kcal), protein: write(per100g.protein), fat: write(per100g.fat), carbs: write(per100g.carbs),
    fibre: write(extras.fibre), saturatedFat: write(extras.saturatedFat),
  };
};

/** The fields that hold no number, or are empty and must not be. The server has the last word. */
export function problemsOfFood({ name, per100g }: OwnFood): ("name" | Value)[] {
  const missing = NUTRIENTS.filter((nutrient) => !Number.isFinite(decimalNumber(per100g[nutrient]) ?? Number.NaN));
  const unclear = EXTRAS.filter((extra) => Number.isNaN(decimalNumber(per100g[extra])));
  return [...(name.trim() ? [] : ["name" as const]), ...missing, ...unclear];
}

type OwnFoodFieldsProps = {
  food: OwnFood;
  problems: string[];
  /** What to do if the package says nothing. */
  hint?: string;
  onChange: (food: OwnFood) => void;
};

/** A food of the household's own, with what the package says about it. */
export function OwnFoodFields({ food, problems, hint, onChange }: OwnFoodFieldsProps) {
  const { t } = useI18n();
  const texts = t.scan.sheet;
  const sections = useSections();
  const inputOf = (value: Value) => ({
    inputMode: "decimal" as const,
    autoComplete: "off",
    maxLength: 10,
    value: food.per100g[value],
    onChange: (event: ChangeEvent<HTMLInputElement>) => onChange({ ...food, per100g: { ...food.per100g, [value]: event.target.value } }),
  });
  return (
    <>
      <TextField
        label={t.ownFood.name}
        error={problems.includes("name") ? texts.nameMissing : undefined}
        autoComplete="off"
        maxLength={100}
        value={food.name}
        onChange={(event) => onChange({ ...food, name: event.target.value })}
      />
      <SelectField
        label={t.ownFood.section}
        options={sections.map(({ section, name }) => ({ value: section, label: name }))}
        value={food.section}
        onChange={(event) => onChange({ ...food, section: event.target.value as Section })}
      />
      <fieldset className="grid grid-cols-2 items-start gap-x-4 gap-y-5">
        <legend className="mb-1 font-semibold">{texts.perHundred}</legend>
        {hint && <p className="col-span-2 text-sm text-muted">{hint}</p>}
        {NUTRIENTS.map((nutrient) => (
          <TextField
            key={nutrient}
            label={t.goals.fields[nutrient]}
            error={problems.includes(nutrient) ? fill(texts.nutrientWrong, { max: nutrient === "kcal" ? 900 : 100 }) : undefined}
            {...inputOf(nutrient)}
          />
        ))}
        <p className="col-span-2 text-sm text-muted">{t.ownFood.extrasHint}</p>
        {EXTRAS.map((extra) => (
          <TextField
            key={extra}
            label={t.ownFood.extras[extra]}
            error={problems.includes(extra) ? t.errors.invalidExtras : undefined}
            required={false}
            {...inputOf(extra)}
          />
        ))}
        <div className="col-span-2">
          <ProduceField value={food.isProduce} onChange={(event) => onChange({ ...food, isProduce: event.target.value as Answer })} />
        </div>
      </fieldset>
    </>
  );
}
