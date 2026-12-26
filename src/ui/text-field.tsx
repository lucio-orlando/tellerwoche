import { type ComponentProps, type ReactNode, useId } from "react";

export type TextFieldProps = Omit<ComponentProps<"input">, "className" | "id"> & {
  label: string;
  hint?: ReactNode;
  error?: string;
  /** Sits inside the field at its end, such as a button. */
  end?: ReactNode;
};

/** Required unless `required={false}`. */
export function TextField({ label, hint, error, end, ...input }: TextFieldProps) {
  const id = useId();
  const descriptions = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <div className="flex items-center rounded-control border-2 border-outline bg-surface outline-enamel has-aria-invalid:border-danger has-[input:focus]:outline-3 has-[input:focus]:outline-offset-1">
        <input
          id={id}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={descriptions || undefined}
          className="min-h-11 w-full min-w-0 grow rounded-control bg-transparent px-3 outline-none"
          {...input}
        />
        {end}
      </div>
      {error && (
        <p id={`${id}-error`} className="font-medium text-danger">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
