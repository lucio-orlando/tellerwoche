"use client";

import { Plus, ScanBarcode } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { ListView } from "@/server/shopping";
import { SettingsLink } from "@/ui/settings-link";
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
    <header className="top-0 z-10 -mx-4 -mt-[max(1.5rem,env(safe-area-inset-top))] mb-4 bg-ground px-4 pt-safe-3 @min-[20rem]:screen-high:sticky wide:top-19 wide:mx-0 wide:mb-6 wide:px-0">
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1 pb-3 wide:items-center wide:gap-x-3">
        {/* Without room beside the title, the number goes below it, and the buttons stay where they are. */}
        <div className="flex min-w-0 grow basis-36 flex-wrap items-center gap-x-3 @max-[20rem]:basis-0">
          <div className="grow basis-28">
            <h1 className="text-xl whitespace-nowrap @max-[24rem]:text-lg @max-[20rem]:text-[min(var(--text-lg),calc((100cqi-52px)/4.7))]">{t.shopping.title}</h1>
            <p className="text-muted @max-[24rem]:text-sm">{fill(t.shopping.until, { day: dayText(list.endDate, i18n) })}</p>
          </div>
          {rows.length > 0 && (
            <p aria-live="polite" className="text-row font-bold">
              {open > 0 ? plural(t.shopping.left, open, locale) : t.shopping.allSettled}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 @max-[20rem]:order-last @max-[20rem]:basis-full wide:gap-3">
          {/* Once everything is settled, `AllDone` leads there with a button. */}
          {(open > 0 || rows.length === 0) && (
            <Link
              href="/scannen"
              aria-label={t.scan.title}
              className="grid size-12 shrink-0 place-items-center rounded-full border-2 border-ink text-ink hover:bg-quiet"
            >
              <ScanBarcode className="size-6" aria-hidden="true" />
            </Link>
          )}
          <button
            type="button"
            onClick={onAdd}
            aria-label={t.shopping.add}
            className="grid size-12 shrink-0 place-items-center rounded-full bg-ink text-ground hover:bg-ink/85"
          >
            <Plus className="size-6" aria-hidden="true" />
          </button>
        </div>
        <SettingsLink />
      </div>
      <svg className="block h-1.5 w-full rounded-full bg-quiet" aria-hidden="true">
        <rect width={`${share * 100}%`} height="100%" rx="3" className="fill-ink transition-[width] duration-300 ease-out" />
      </svg>
    </header>
  );
}
