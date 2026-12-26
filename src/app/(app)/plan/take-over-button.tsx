"use client";

import { CopyPlus } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { usePlanner } from "./planner";

/** Quiet, as most weeks are planned already when somebody sees it. An empty week has a real button. */
export function TakeOverButton() {
  const { t } = useI18n();
  const { takeOver } = usePlanner();
  return (
    <button type="button" onClick={takeOver} className="flex min-h-11 items-center gap-2 rounded-field px-3 font-semibold text-ink hover:bg-quiet">
      <CopyPlus className="size-5 shrink-0" aria-hidden="true" />
      {t.takeOver.title}
    </button>
  );
}
