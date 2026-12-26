import { useI18n } from "@/i18n/client";

/** For a part of the page that takes its time, while the rest can be used. */
export function LoadingLine() {
  const { t } = useI18n();
  return (
    <p role="status" className="animate-late px-1 text-muted">
      {t.loading}
    </p>
  );
}
