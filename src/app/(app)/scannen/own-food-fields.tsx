import type { Section } from "@/domain/food";
import type { Macros } from "@/domain/nutrition";
import { decimalNumber } from "@/forms/typed-number";
import { useI18n } from "@/i18n/client";
import type { Locale } from "@/i18n/locale";
import { fill, formatNumber } from "@/i18n/format";
import { SelectField } from "@/ui/select-field";
import { TextField } from "@/ui/text-field";
import { useSections } from "../sections";

export const NUTRIENTS = ["kcal", "protein", "fat", "carbs"] as const satisfies (keyof Macros)[];

/** As it is typed. */
export type OwnFood = { name: string; section: Section; per100g: Record<(typeof NUTRIENTS)[number], string> };

/** Known values as somebody would type them. An unknown one stays empty. */
export const typedValues = (per100g: Partial<Macros>, locale: Locale): OwnFood["per100g"] => {
  const write = (value: number | undefined) => (value === undefined ? "" : formatNumber(value, locale, { useGrouping: false }));
  return { kcal: write(per100g.kcal), protein: write(per100g.protein), fat: write(per100g.fat), carbs: write(per100g.carbs) };
};

/** The fields that are empty or hold no number. The server has the last word. */
export function problemsOfFood({ name, per100g }: OwnFood): ("name" | (typeof NUTRIENTS)[number])[] {
  const missing = NUTRIENTS.filter((nutrient) => !Number.isFinite(decimalNumber(per100g[nutrient]) ?? Number.NaN));
  return [...(name.trim() ? [] : ["name" as const]), ...missing];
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
            inputMode="decimal"
            autoComplete="off"
            maxLength={10}
            value={food.per100g[nutrient]}
            onChange={(event) => onChange({ ...food, per100g: { ...food.per100g, [nutrient]: event.target.value } })}
          />
        ))}
      </fieldset>
    </>
  );
}
