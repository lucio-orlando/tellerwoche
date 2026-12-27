import { useId } from "react";
import { FieldError } from "./field";

type ChoiceFieldProps = {
  name: string;
  label: string;
  options: { value: string; label: string; hint?: string; lang?: string }[];
  defaultValue?: string;
  error?: string;
};

/** One answer out of a few, all visible at once. Required. */
export function ChoiceField({ name, label, options, defaultValue, error }: ChoiceFieldProps) {
  const id = useId();
  return (
    <fieldset className="grid gap-2" aria-describedby={error && `${id}-error`}>
      <legend className="mb-1.5 font-semibold">{label}</legend>
      {options.map(({ value, label, hint, lang }) => (
        <label
          key={value}
          lang={lang}
          className="flex min-h-14 cursor-pointer items-start gap-3 rounded-field border-[1.5px] border-outline bg-quiet px-[min(1rem,5vw)] py-3.5 outline-ink has-checked:border-ink has-checked:ring-[1.5px] has-checked:ring-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-1"
        >
          <input
            type="radio"
            name={name}
            value={value}
            defaultChecked={value === defaultValue}
            required
            aria-invalid={error ? true : undefined}
            className="mt-px size-5.5 shrink-0 accent-ink outline-none"
          />
          <span>
            <span className="block font-semibold">{label}</span>
            {hint && <span className="block text-sm text-muted">{hint}</span>}
          </span>
        </label>
      ))}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </fieldset>
  );
}
