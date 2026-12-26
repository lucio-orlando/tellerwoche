import type { ComponentProps, ReactNode } from "react";
import { boxClass, Field, type FieldProps } from "./field";

export type TextFieldProps = Omit<ComponentProps<"input">, "className" | "id"> &
  FieldProps & {
    /** Sits inside the field at its end, such as a button. */
    end?: ReactNode;
  };

/** Required unless `required={false}`. */
export function TextField({ label, hint, error, end, ...input }: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <div className={boxClass}>
          <input
            required
            className="min-h-11 w-full min-w-0 grow rounded-control bg-transparent px-3 outline-none"
            {...control}
            {...input}
          />
          {end}
        </div>
      )}
    </Field>
  );
}
