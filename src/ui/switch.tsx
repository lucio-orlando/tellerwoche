"use client";

import { type ComponentProps, useId } from "react";

type SwitchProps = Omit<ComponentProps<"input">, "className" | "children" | "id" | "type" | "role" | "onChange"> & {
  label: string;
  hint?: string;
  onCheckedChange?: (checked: boolean) => void;
};

/**
 * A checkbox that looks like a switch. The one of Radix needs a style attribute, which the content policy
 * forbids. The knob is all border, as systems with colours of their own take backgrounds away.
 */
export function Switch({ label, hint, onCheckedChange, ...field }: SwitchProps) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <div>
        <label htmlFor={id} className="block py-1 font-semibold">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-sm text-muted">
            {hint}
          </p>
        )}
      </div>
      <input
        type="checkbox"
        role="switch"
        id={id}
        aria-describedby={hint && `${id}-hint`}
        onChange={(event) => onCheckedChange?.(event.currentTarget.checked)}
        className="relative h-8 w-13 shrink-0 appearance-none rounded-full border-2 border-outline bg-ground transition-colors before:absolute before:top-1 before:left-1 before:size-5 before:rounded-full before:border-10 before:border-outline before:transition-transform after:absolute after:-inset-2 checked:border-enamel checked:bg-enamel checked:before:translate-x-5 checked:before:border-on-enamel disabled:pointer-events-none disabled:opacity-60"
        {...field}
      />
    </div>
  );
}
