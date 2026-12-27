import type { ComponentProps } from "react";
import type { Answer } from "@/forms/food-values";
import { useI18n } from "@/i18n/client";
import { SelectField } from "@/ui/select-field";

/** Whether an own food counts as vegetables and fruit, which its values do not tell. */
export function ProduceField(select: Omit<ComponentProps<typeof SelectField>, "label" | "hint" | "options">) {
  const { t } = useI18n();
  const { label, hint, unknown, yes, no } = t.ownFood.produce;
  const options: { value: Answer; label: string }[] = [{ value: "", label: unknown }, { value: "yes", label: yes }, { value: "no", label: no }];
  return <SelectField label={label} hint={hint} options={options} {...select} />;
}
