"use client";

import { Check, Refrigerator } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { choicePillClass } from "@/ui/pill";
import { SearchField } from "@/ui/search-field";
import { addressOf, nameOf } from "./address";
import { useFilters } from "./recipe-filters";

/** The field for a title, and the filter for what is at home. */
export function RecipeSearch() {
  const { t } = useI18n();
  const { shown, field, look, choose } = useFilters();
  const { search, isAtHome, category } = shown;
  const Icon = isAtHome ? Check : Refrigerator;
  return (
    <div className="grid min-w-0 grow grid-cols-[minmax(0,1fr)] justify-items-start gap-3 wide:flex wide:items-center">
      <form action="/rezepte" role="search" className="w-full wide:max-w-85">
        {category && <input type="hidden" name="nach" value={nameOf(category)} />}
        {isAtHome && <input type="hidden" name="da" value="1" />}
        <SearchField ref={field} label={t.recipes.search} shortLabel={t.actions.search} name="suche" defaultValue={search} onChange={look} />
      </form>
      {/* A link, as the list comes from the server, and going back leads to where one was. */}
      <Link
        href={addressOf({ ...shown, isAtHome: !isAtHome })}
        onNavigate={(event) => {
          event.preventDefault();
          // From what is on the screen, so that a second tap out of impatience does not undo the first.
          choose({ isAtHome: !isAtHome });
        }}
        aria-current={isAtHome || undefined}
        className={`${choicePillClass} flex min-h-11 items-center gap-2 px-4 py-1 wide:shrink-0`}
      >
        <Icon className="size-5 shrink-0" aria-hidden="true" />
        {t.recipes.atHome}
      </Link>
    </div>
  );
}
