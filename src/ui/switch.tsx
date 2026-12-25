"use client";

import { Switch as Radix } from "radix-ui";
import { type ComponentProps, useId } from "react";

type SwitchProps = Omit<ComponentProps<typeof Radix.Root>, "className" | "children" | "id"> & {
  label: string;
  hint?: string;
};

export function Switch({ label, hint, ...field }: SwitchProps) {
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
      <Radix.Root
        id={id}
        aria-describedby={hint && `${id}-hint`}
        className="relative h-8 w-13 shrink-0 rounded-full border-2 border-outline bg-ground transition-colors after:absolute after:-inset-2 disabled:pointer-events-none disabled:opacity-60 data-[state=checked]:border-enamel data-[state=checked]:bg-enamel"
        {...field}
      >
        <Radix.Thumb className="block size-5 translate-x-1 rounded-full bg-outline transition-transform data-[state=checked]:translate-x-6 data-[state=checked]:bg-on-enamel" />
      </Radix.Root>
    </div>
  );
}
