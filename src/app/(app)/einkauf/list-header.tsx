"use client";

import { Plus, ScanBarcode } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { ListView } from "@/server/shopping";
import type { Row } from "./rows";
import { dayText } from "./texts";

type ListHeaderProps = { list: ListView; rows: Row[]; onAdd: () => void };

/**
 * What is still missing, in sight all the time unless large text or a low screen leaves no room for it. Its
 * lower edge is a rim that closes with every tick.
 */
export function ListHeader({ list, rows, onAdd }: ListHeaderProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const open = rows.filter(({ state }) => state === "needed").length;
  const share = rows.length === 0 ? 0 : (rows.length - open) / rows.length;
  return (
    <header className="top-0 z-10 -mx-4 -mt-[max(1.5rem,env(safe-area-inset-top))] mb-4 bg-ground px-4 pt-safe-3 @min-[20rem]:screen-high:sticky wide:mx-0 wide:mb-6 wide:px-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-3">
        {/* Without room beside the title, the number goes below it, and the buttons stay where they are. */}
        <div className="flex min-w-0 grow basis-40 flex-wrap items-center gap-x-3">
          <div className="min-w-0 grow basis-28">
            <h1 className="text-xl">{t.shopping.title}</h1>
            <p className="text-muted">{fill(t.shopping.until, { day: dayText(list.endDate, i18n) })}</p>
          </div>
          {rows.length > 0 && (
            <p aria-live="polite" className="text-lg font-bold [font-stretch:80%]">
              {open > 0 ? plural(t.shopping.left, open, locale) : t.shopping.allSettled}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3">
          {/* Once everything is settled, `AllDone` leads there with a button. */}
          {(open > 0 || rows.length === 0) && (
            <Link
              href="/scannen"
              aria-label={t.scan.title}
              className="grid size-12 shrink-0 place-items-center rounded-full border-2 border-enamel text-enamel hover:bg-enamel-soft"
            >
              <ScanBarcode className="size-6" aria-hidden="true" />
            </Link>
          )}
          <button
            type="button"
            onClick={onAdd}
            aria-label={t.shopping.add}
            className="grid size-12 shrink-0 place-items-center rounded-full bg-enamel text-on-enamel hover:bg-enamel-strong"
          >
            <Plus className="size-6" aria-hidden="true" />
          </button>
        </div>
      </div>
      <svg className="block h-1.5 w-full rounded-full bg-enamel-soft" aria-hidden="true">
        <rect width={`${share * 100}%`} height="100%" rx="3" className="fill-enamel transition-[width] duration-300 ease-out" />
      </svg>
    </header>
  );
}
