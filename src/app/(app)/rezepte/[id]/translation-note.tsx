import { Languages } from "lucide-react";
import Link from "next/link";
import type { I18n } from "@/i18n/client";
import { textLinkClass } from "@/ui/text-link";

type TranslationNoteProps = { recipeId: string; isOriginal: boolean; i18n: I18n };

/** For a recipe that is translated: what is shown now, and the way to the other one. */
export function TranslationNote({ recipeId, isOriginal, i18n: { t } }: TranslationNoteProps) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-muted">
      <span className="flex items-center gap-2">
        <Languages className="size-5 shrink-0" aria-hidden="true" />
        {isOriginal ? t.recipe.isOriginal : t.recipe.translated}
      </span>
      <Link href={`/rezepte/${recipeId}${isOriginal ? "" : "?original=1"}`} replace scroll={false} className={textLinkClass}>
        {isOriginal ? t.recipe.showTranslation : t.recipe.showOriginal}
      </Link>
    </p>
  );
}
