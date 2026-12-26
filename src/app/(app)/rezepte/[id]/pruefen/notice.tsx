"use client";

import { Info } from "lucide-react";
import { ActionButton } from "@/forms/action-button";
import { useI18n } from "@/i18n/client";
import { retrySplitAction } from "../../actions";

/** What went differently from usual, said once above all lines. */
export function Notice({ recipeId, texts, canRetry }: { recipeId: string; texts: string[]; canRetry: boolean }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-4 rounded-card bg-enamel-soft p-4 wide:p-5">
      {texts.map((text) => (
        <p key={text} className="flex gap-2.5">
          <Info className="mt-0.5 size-5 shrink-0 text-enamel" aria-hidden="true" />
          {text}
        </p>
      ))}
      {canRetry && <ActionButton action={retrySplitAction} fields={{ recipeId }} label={t.review.retry} />}
    </div>
  );
}
