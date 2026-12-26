"use client";

import { useI18n } from "@/i18n/client";
import { Plate } from "./plate";

/** The highlight walks around the plate, day by day. It waits a moment, so that quick pages do not flicker. */
export function LoadingState() {
  const { t } = useI18n();
  return (
    <div role="status" className="grid animate-late justify-items-center gap-3 py-16 text-muted">
      <Plate day={0} className="size-16 animate-days text-outline" />
      {t.loading}
    </div>
  );
}
