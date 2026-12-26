"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import { Plate } from "@/ui/plate";

const SLOW_MS = 10_000;

/** What happens while a recipe is read, and a word of patience if that takes long. */
export function Progress({ isRunning, text }: { isRunning: boolean; text: string }) {
  return (
    // Always there, as screen readers only announce changes inside of it. Empty, it takes no gap of the form.
    <div aria-live="polite" className="empty:absolute">{isRunning && <Running text={text} />}</div>
  );
}

function Running({ text }: { text: string }) {
  const { t } = useI18n();
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className="flex items-center gap-3 text-muted">
      <Plate day={0} className="size-8 shrink-0 animate-days text-enamel" />
      {isSlow ? t.newRecipe.slow : text}
    </p>
  );
}
