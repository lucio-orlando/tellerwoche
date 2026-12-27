"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { CATEGORIES } from "@/domain/strengths";
import { useI18n } from "@/i18n/client";
import { addressOf } from "./address";
import { useFilters } from "./recipe-filters";

/** All recipes, or those that have the most or the least of something. On a phone, the row goes on beyond the edge. */
export function CategoryTabs() {
  const { t } = useI18n();
  const { shown, choose } = useFilters();
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>("[aria-current]");
    // Only sideways: the page stays where it is.
    if (chosen) row.current!.scrollLeft = chosen.offsetLeft - (row.current!.clientWidth - chosen.offsetWidth) / 2;
  }, [shown.category]);
  return (
    <nav
      ref={row}
      aria-label={t.categories.label}
      className="relative -mx-edge mt-2 flex gap-x-5.5 overflow-x-auto pr-(--edge-right) pl-(--edge-left) [scrollbar-width:none] wide:mt-4 wide:gap-x-8"
    >
      {[null, ...CATEGORIES].map((category) => (
        <Link
          key={category}
          href={addressOf({ ...shown, category })}
          onNavigate={(event) => {
            event.preventDefault();
            choose({ category });
          }}
          aria-current={category === shown.category || undefined}
          className="flex min-h-11 shrink-0 items-end border-b-4 border-transparent pt-2 pb-1.5 font-semibold whitespace-nowrap text-muted -outline-offset-2 hover:text-ink aria-[current]:border-ink aria-[current]:text-ink wide:text-row forced-colors:not-aria-[current]:border-[Canvas]"
        >
          {category ? t.categories.by[category] : t.categories.all}
        </Link>
      ))}
    </nav>
  );
}
