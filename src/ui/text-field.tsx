import type { ComponentProps, ReactNode } from "react";
import { boxClass, Field, type FieldProps } from "./field";

export type TextFieldProps = Omit<ComponentProps<"input">, "className" | "id"> &
  FieldProps & {
    /** Sits inside the field at its end, such as a button. With very large text, it goes below what is typed. */
    end?: ReactNode;
  };

/** Required unless `required={false}`. */
export function TextField({ label, hint, error, end, ...input }: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <div className={`${boxClass} flex-wrap`}>
          <input
            required
            className="min-h-11 min-w-0 grow basis-16 self-stretch rounded-field bg-transparent px-[min(1rem,5vw)] text-row outline-none placeholder:text-muted"
            {...control}
            {...input}
          />
          {end}
        </div>
      )}
    </Field>
  );
}
