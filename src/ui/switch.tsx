"use client";

import { useId } from "react";

type SwitchProps = {
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
};

/**
 * For what is saved at once. A button and not a checkbox: browsers change a checkbox before the scripts have
 * arrived, and give it its old state when somebody goes back. It would then show what was never saved. The
 * switch of Radix adds such a checkbox, with a style attribute that the content policy forbids.
 */
export function Switch({ label, hint, checked, onCheckedChange, disabled }: SwitchProps) {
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
      {/* The knob is all border, as systems with colours of their own take backgrounds away. */}
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={checked}
        aria-describedby={hint && `${id}-hint`}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className="relative h-8 w-13 shrink-0 rounded-full border-2 border-outline bg-ground transition-colors before:absolute before:inset-y-0 before:left-1 before:my-auto before:size-5 before:rounded-full before:border-[0.625rem] before:border-outline before:transition-transform after:absolute after:-inset-2 disabled:pointer-events-none disabled:opacity-60 aria-checked:border-enamel aria-checked:bg-enamel aria-checked:before:translate-x-5 aria-checked:before:border-on-enamel"
      />
    </div>
  );
}
