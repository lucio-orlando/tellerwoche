"use client";

import { Plate } from "@/ui/plate";

/** What happens while a recipe is read. */
export function Progress({ isRunning, text }: { isRunning: boolean; text: string }) {
  return (
    // Always there, as screen readers only announce changes inside of it. Empty, it takes no gap of the form.
    <div aria-live="polite" className="empty:absolute">
      {isRunning && (
        <p className="flex items-center gap-3 text-muted">
          <Plate day={0} className="size-8 shrink-0 animate-days text-outline" />
          {text}
        </p>
      )}
    </div>
  );
}
