"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { NOTE, NOTE_REGION } from "@/ui/notes";
import { useShoppingStore } from "../einkauf/shopping-provider";
import { useScans } from "./scan-provider";
import { openAmong, waitingAmong } from "./scan-store";

/** One of the `Notes`: says on every other page that scans are not in the stock yet. */
export function ScanNote() {
  const { t, locale } = useI18n();
  const { entries } = useScans();
  const path = usePathname();
  const shopping = useShoppingStore();
  const { trouble } = useSyncExternalStore(shopping.subscribe, shopping.getState, shopping.getState);
  // Without a connection, `TroubleNote` counts those that only wait for it.
  const waiting = trouble === "unreachable" ? waitingAmong(entries) : [];
  const count = openAmong(entries).filter((entry) => !waiting.includes(entry)).length;
  const isShown = count > 0 && path !== "/scannen";
  return (
    <div role="status" className={NOTE_REGION}>
      {isShown && (
        <div
          className={`${NOTE} flex w-full max-w-md flex-wrap items-center justify-between gap-x-4 border-2 border-enamel bg-surface px-4 py-1 @max-[15rem]:px-3 @max-[15rem]:text-sm`}
        >
          <p className="min-w-0 grow basis-48 py-1">{plural(t.scan.note, count, locale)}</p>
          <Link href="/scannen" className="inline-flex min-h-11 items-center font-semibold text-enamel underline underline-offset-4">
            {t.scan.toScans}
          </Link>
        </div>
      )}
    </div>
  );
}
