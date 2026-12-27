import { Plus } from "lucide-react";
import Link from "next/link";
import type { I18n } from "@/i18n/client";
import { iconButtonClass } from "@/ui/icon-button";
import { SettingsLink } from "@/ui/settings-link";
import { AddLink } from "./add-link";
import type { Wanted } from "./address";
import { CategoryTabs } from "./category-tabs";
import { RecipeFilters } from "./recipe-filters";
import { RecipeSearch } from "./recipe-search";

type RecipesHeaderProps = {
  wanted: Wanted;
  /** While the list is empty and something else would fill it. */
  isAddingQuiet: boolean;
  i18n: I18n;
};

/**
 * On a phone, adding is a plus beside the title. On a wide screen everything shares one row, with adding at its end, so
 * there are two links of which one is there at a time: a keyboard gets to them in the order that can be seen.
 */
export function RecipesHeader({ wanted, isAddingQuiet, i18n: { t } }: RecipesHeaderProps) {
  return (
    <RecipeFilters {...wanted}>
      <header className="@container mb-4.5 wide:mb-6">
        <div className="grid gap-x-7 gap-y-3 wide:flex wide:items-center">
          <div className="flex items-start gap-2">
            {/* The buttons and their gaps take 104 px and do not grow with large text. In every language the title is up to 3.5 times as wide as its letters are large, so 4 leaves some room. */}
            <h1 className="min-w-0 grow text-xl @max-[20rem]:text-[min(var(--text-xl),calc((100cqi-104px)/4))]">{t.recipes.title}</h1>
            <Link
              href="/rezepte/neu"
              aria-label={t.recipes.add}
              className={`${iconButtonClass("quiet")} @max-[20rem]:size-[44px] wide:hidden`}
            >
              <Plus className="size-5.5" aria-hidden="true" />
            </Link>
            <SettingsLink />
          </div>
          <RecipeSearch />
          <div className="ml-auto shrink-0 max-wide:hidden">
            <AddLink text={t.recipes.addShort} label={t.recipes.add} isQuiet={isAddingQuiet} />
          </div>
        </div>
        <CategoryTabs />
        {wanted.isAtHome && <p className="mt-3 text-sm text-muted">{t.recipes.atHomeHint}</p>}
      </header>
    </RecipeFilters>
  );
}
