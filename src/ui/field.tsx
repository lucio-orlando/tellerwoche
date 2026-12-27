import { CircleAlert } from "lucide-react";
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
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** What is wrong with one answer. The icon says it as well, as a colour alone is not seen by everybody. */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="flex gap-1.5 font-medium text-danger">
      <CircleAlert className="mt-0.5 size-5 max-w-[6vw] shrink-0" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** The surface around a control. It shows the focus, as the control may share it with a button. */
export const boxClass =
  "flex min-h-14 items-center rounded-field border-[1.5px] border-outline bg-quiet outline-ink has-aria-invalid:border-danger has-[:is(input,select,textarea):focus]:outline-3 has-[:is(input,select,textarea):focus]:outline-offset-1";
