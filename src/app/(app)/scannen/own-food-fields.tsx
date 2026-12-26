import type { Section } from "@/domain/food";
import type { Macros } from "@/domain/nutrition";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { SelectField } from "@/ui/select-field";
import { TextField } from "@/ui/text-field";
import { useSections } from "../sections";

export const NUTRIENTS = ["kcal", "protein", "fat", "carbs"] as const satisfies (keyof Macros)[];

/** As it is typed. */
export type OwnFood = { name: string; section: Section; per100g: Record<(typeof NUTRIENTS)[number], string> };

type OwnFoodFieldsProps = { food: OwnFood; problems: string[]; onChange: (food: OwnFood) => void };

/** A food that the household does not have yet, with what the package says about it. */
export function OwnFoodFields({ food, problems, onChange }: OwnFoodFieldsProps) {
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
        <legend className="font-semibold">{texts.perHundred}</legend>
        <p className="col-span-2 -mt-1 text-sm text-muted">{texts.nutrientsHint}</p>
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
