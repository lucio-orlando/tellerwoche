import type { ComponentProps } from "react";
import { boxClass, Field, type FieldProps } from "./field";

type TextAreaProps = Omit<ComponentProps<"textarea">, "className" | "id"> & FieldProps;

/** For several lines. Grows with its text where the browser can do that. Required unless `required={false}`. */
export function TextArea({ label, hint, error, rows = 6, ...textarea }: TextAreaProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <div className={boxClass}>
          <textarea
            required
            rows={rows}
            className="field-sizing-content max-h-[60dvh] min-h-32 w-full min-w-0 grow rounded-field bg-transparent px-[min(1rem,5vw)] py-3 outline-none"
            {...control}
            {...textarea}
          />
        </div>
      )}
    </Field>
  );
}
