import { ExternalLink } from "lucide-react";
import { ActionButton } from "@/forms/action-button";
import type { I18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { RecipeView } from "@/server/recipes";
import { textLinkClass } from "@/ui/text-link";
import { archiveAction, restoreAction } from "./actions";

/** Where the recipe comes from, and how to put it away. */
export function Around({ recipe: { id, sourceUrl, isArchived }, i18n: { t } }: { recipe: RecipeView; i18n: I18n }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] justify-items-start gap-4">
      {sourceUrl && (
        <a href={sourceUrl} rel="noreferrer noopener" className={`gap-2 hyphens-auto ${textLinkClass}`}>
          <ExternalLink className="size-5 shrink-0" aria-hidden="true" />
          {fill(t.recipe.source, { site: new URL(sourceUrl).hostname.replace(/^www\./, "") })}
        </a>
      )}
      <p className="text-sm text-muted">{isArchived ? t.recipe.archived : t.recipe.archiveText}</p>
      <ActionButton
        key={String(isArchived)}
        action={isArchived ? restoreAction : archiveAction}
        fields={{ recipeId: id }}
        label={isArchived ? t.recipe.restore : t.recipe.archive}
      />
    </div>
  );
}
