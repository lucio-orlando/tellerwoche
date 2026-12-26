"use client";

import { useI18n } from "@/i18n/client";

/** Says below a button that there is no answer yet, and what can be done. `about` is what stands above it. */
export function LateNote({ isLate, about }: { isLate: boolean; about: "form" | "press" | "once" }) {
  const { t } = useI18n();
  return (
    // Always there, as screen readers only announce changes inside of it. Empty, it takes no gap.
    <p aria-live="polite" className="text-muted empty:absolute">
      {isLate && t.late[about]}
    </p>
  );
}
