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
        <label htmlFor={id} className="block py-1 text-row font-semibold">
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
        className="relative h-8.5 w-15 shrink-0 rounded-full border-2 border-outline bg-quiet transition-colors before:absolute before:inset-y-0 before:left-0.5 before:my-auto before:size-6.5 before:rounded-full before:border-[0.8125rem] before:border-outline before:transition-transform after:absolute after:-inset-2 disabled:pointer-events-none disabled:opacity-60 aria-checked:border-ink aria-checked:bg-ink aria-checked:before:translate-x-6.5 aria-checked:before:border-ground"
      />
    </div>
  );
}
