import { useId } from "react";
import { FieldError } from "./field";
import { listClass } from "./list";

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
    <fieldset aria-describedby={error && `${id}-error`}>
      <legend className="mb-1 font-semibold">{label}</legend>
      <div className={listClass}>
        {options.map(({ value, label, hint, lang }) => (
          <label
            key={value}
            lang={lang}
            className="flex min-h-14 cursor-pointer items-start gap-3 px-4 py-3.5 -outline-offset-4 outline-ink hover:bg-quiet has-focus-visible:outline-3 wide:px-5"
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
            <span className="min-w-0">
              <span className="block font-semibold">{label}</span>
              {hint && <span className="block text-sm text-muted">{hint}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </fieldset>
  );
}
