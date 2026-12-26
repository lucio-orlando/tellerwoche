import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";
import { boxClass, Field, type FieldProps } from "./field";

type SelectFieldProps = Omit<ComponentProps<"select">, "className" | "id" | "children"> &
  FieldProps & { options: { value: string; label: string }[] };

/** One of many, in the list that the phone knows best. */
export function SelectField({ label, hint, error, options, ...select }: SelectFieldProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <div className={`${boxClass} relative`}>
          <select
            className="min-h-11 w-full min-w-0 grow appearance-none rounded-control bg-surface pr-10 pl-3 outline-none"
            {...control}
            {...select}
          >
            {options.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 size-5 text-muted" aria-hidden="true" />
        </div>
      )}
    </Field>
  );
}
