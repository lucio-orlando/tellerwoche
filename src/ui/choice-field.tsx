import { useId } from "react";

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
    <fieldset className="grid gap-3" aria-describedby={error && `${id}-error`}>
      <legend className="mb-3 font-semibold">{label}</legend>
      {options.map(({ value, label, hint, lang }) => (
        <label
          key={value}
          lang={lang}
          className="flex min-h-12 cursor-pointer items-start gap-3 rounded-control border-2 border-outline px-3.5 py-2.5 outline-enamel has-checked:border-enamel has-checked:bg-enamel-soft has-focus-visible:outline-3 has-focus-visible:outline-offset-1"
        >
          <input
            type="radio"
            name={name}
            value={value}
            defaultChecked={value === defaultValue}
            required
            aria-invalid={error ? true : undefined}
            className="mt-0.5 size-5 shrink-0 accent-enamel outline-none"
          />
          <span>
            <span className="block font-semibold">{label}</span>
            {hint && <span className="block text-sm text-muted">{hint}</span>}
          </span>
        </label>
      ))}
      {error && (
        <p id={`${id}-error`} className="font-medium text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
