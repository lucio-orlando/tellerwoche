"use client";

import { NUTRIENTS } from "@/domain/nutrition";
import type { FieldState } from "@/forms/action-form";
import { useI18n } from "@/i18n/client";
import type { Goals } from "@/server/person-rows";
import { TextField } from "@/ui/text-field";

type Field = (name: string) => FieldState;

/** What the fields hold at first. */
export const goalValues = (goals: Goals): Record<string, string> =>
  Object.fromEntries(NUTRIENTS.map((name) => [name, goals[name]?.toString() ?? ""]));

/** Asked for right in the form, which only then knows that a field shows its error. */
export const goalFields = (field: Field) => ({ kcal: field("kcal"), protein: field("protein"), fat: field("fat"), carbs: field("carbs") });

/** The four goals of a day, two in a row if there is room. Each says its unit at the end, and in its name for screen readers. */
export function GoalsFields({ fields }: { fields: ReturnType<typeof goalFields> }) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(8rem,40%)),1fr))] items-start gap-x-4 gap-y-5">
      {NUTRIENTS.map((name) => (
        <TextField
          key={name}
          label={name === "kcal" ? t.goals.energy : t.nutrition[name]}
          aria-label={t.goals.fields[name]}
          required={false}
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          end={
            <span aria-hidden="true" className="ml-auto pr-[min(1rem,5vw)] text-muted">
              {name === "kcal" ? t.nutrition.kcal : t.units.g.other}
            </span>
          }
          {...fields[name]}
        />
      ))}
    </div>
  );
}
