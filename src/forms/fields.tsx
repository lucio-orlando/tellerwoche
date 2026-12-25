"use client";

import { useI18n } from "@/i18n/client";
import { PasswordField } from "@/ui/password-field";
import { TextField } from "@/ui/text-field";
import type { FieldState } from "./action-form";

export function NameField(field: FieldState & { hint?: string }) {
  const { t } = useI18n();
  return <TextField label={t.fields.name} autoComplete="name" maxLength={100} {...field} />;
}

export function EmailField(field: FieldState) {
  const { t } = useI18n();
  // "username" lets password managers save the login completely.
  return <TextField label={t.fields.email} type="email" autoComplete="username" maxLength={254} {...field} />;
}

export function NewPasswordField({ label, ...field }: FieldState & { label: string }) {
  const { t } = useI18n();
  return (
    <PasswordField
      label={label}
      hint={t.fields.passwordHint}
      autoComplete="new-password"
      minLength={12}
      maxLength={128}
      {...field}
    />
  );
}
