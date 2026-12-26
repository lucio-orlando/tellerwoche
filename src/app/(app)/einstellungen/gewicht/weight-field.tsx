import type { Ref } from "react";
import { useI18n } from "@/i18n/client";
import { TextField } from "@/ui/text-field";

type WeightFieldProps = { typed: string; hint?: string; isWrong: boolean; field?: Ref<HTMLInputElement>; onType: (typed: string) => void };

/** Without a name, and with nothing for the browser to remember and to suggest to somebody else. */
export function WeightField({ typed, hint, isWrong, field, onType }: WeightFieldProps) {
  const { t } = useI18n();
  return (
    <TextField
      ref={field}
      label={t.weight.field}
      hint={hint}
      error={isWrong ? t.errors.invalidOwnWeight : undefined}
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      maxLength={10}
      value={typed}
      onChange={(event) => onType(event.target.value)}
    />
  );
}
