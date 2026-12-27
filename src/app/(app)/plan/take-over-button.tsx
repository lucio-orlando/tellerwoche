"use client";

import { CopyPlus } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { buttonClass } from "@/ui/button";
import { usePlanner } from "./planner";

/** As wide as a phone. */
export function TakeOverButton() {
  const { t } = useI18n();
  const { takeOver } = usePlanner();
  return (
    <button type="button" onClick={takeOver} className={`${buttonClass("secondary")} w-full hyphens-auto wide:w-auto`}>
      <CopyPlus className="size-5.5 shrink-0" aria-hidden="true" />
      {t.takeOver.title}
    </button>
  );
}
