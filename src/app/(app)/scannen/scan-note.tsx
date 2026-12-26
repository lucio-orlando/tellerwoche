"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { useScans } from "./scan-provider";
import { statusOf } from "./scan-store";

/** Says on every other page that scans are not in the stock yet, right above the navigation of a phone. */
export function ScanNote() {
  const { t, locale } = useI18n();
  const { entries } = useScans();
  const path = usePathname();
  const count = entries.filter((entry) => ["open", "failed"].includes(statusOf(entry))).length;
  const isShown = count > 0 && path !== "/scannen";
  return (
    // Always there, so that screen readers notice what appears in it.
    <div
      role="status"
      data-note={isShown || undefined}
      className="pointer-events-none absolute inset-x-0 bottom-full grid justify-items-center px-3 pb-3 wide:fixed wide:bottom-0 wide:left-60 wide:pb-6"
    >
      {isShown && (
        <div className="pointer-events-auto flex w-full max-w-md animate-rise flex-wrap items-center justify-between gap-x-4 rounded-control border-2 border-enamel bg-surface px-4 py-1">
          <p className="min-w-0 grow basis-48 py-1">{plural(t.scan.note, count, locale)}</p>
          <Link href="/scannen" className="inline-flex min-h-11 items-center font-semibold text-enamel underline underline-offset-4">
            {t.scan.toScans}
          </Link>
        </div>
      )}
    </div>
  );
}
