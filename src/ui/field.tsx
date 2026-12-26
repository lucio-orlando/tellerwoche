import { type ReactNode, useId } from "react";

export type FieldProps = { label: string; hint?: ReactNode; error?: string };

/** What the control in a field has to take over, so that its label, hint and error belong to it. */
export type ControlProps = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };

/** The frame of every control: its label above, its error and hint below. */
export function Field({ label, hint, error, children }: FieldProps & { children: (control: ControlProps) => ReactNode }) {
  const id = useId();
  const descriptions = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": descriptions || undefined })}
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

/** The border around a control. It shows the focus, as the control may share it with a button. */
export const boxClass =
  "flex items-center rounded-control border-2 border-outline bg-surface outline-enamel has-aria-invalid:border-danger has-[:is(input,select,textarea):focus]:outline-3 has-[:is(input,select,textarea):focus]:outline-offset-1";
