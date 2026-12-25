"use client";

import type { ComponentProps } from "react";
import { Button } from "./button";

/**
 * Ignores presses while its action runs. A disabled button would lose the focus, and a dialog that
 * opens meanwhile could not give it back.
 */
export function PendingButton({
  pending,
  onClick,
  ...button
}: Omit<ComponentProps<typeof Button>, "disabled"> & { pending: boolean }) {
  return (
    <Button
      {...button}
      aria-disabled={pending || undefined}
      onClick={(event) => (pending ? event.preventDefault() : onClick?.(event))}
    />
  );
}
