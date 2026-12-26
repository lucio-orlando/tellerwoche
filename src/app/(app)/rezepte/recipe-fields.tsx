"use client";

import type { FieldState } from "@/forms/action-form";
import { useI18n } from "@/i18n/client";
import { TextArea } from "@/ui/text-area";
import { TextField } from "@/ui/text-field";

export function TitleField(field: FieldState) {
  const { t } = useI18n();
  return <TextField label={t.recipeForm.title} autoComplete="off" maxLength={200} {...field} />;
}

export function ServingsField(field: FieldState & { hint?: string; required?: boolean }) {
  const { t } = useI18n();
  return (
    <TextField label={t.recipeForm.servings} inputMode="numeric" autoComplete="off" maxLength={5} {...field} />
  );
}

export function StepsField(field: FieldState) {
  const { t } = useI18n();
  return (
    <TextArea label={t.recipeForm.steps} hint={t.recipeForm.stepsHint} required={false} autoComplete="off" {...field} />
  );
}
