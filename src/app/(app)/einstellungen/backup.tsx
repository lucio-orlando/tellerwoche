import { CircleHelp, DatabaseBackup, TriangleAlert } from "lucide-react";
import type { BackupStatus } from "@/domain/backup-schedule";
import { addDays, todayInZurich } from "@/domain/dates";
import type { I18n } from "@/i18n/client";
import { fill, formatDate } from "@/i18n/format";
import { FormMessage } from "@/ui/form-message";
import { ListRow } from "@/ui/list";

// For administrators only: they can look on the server, and nobody else has to worry.

type BackupProps = { status: BackupStatus; i18n: I18n };

/** Above everything else in the settings, once backups are missing. */
export function BackupWarning({ status, i18n: { t } }: BackupProps) {
  const texts = t.settings.backup;
  if (status.state === "old") return <FormMessage tone="error">{fill(texts.oldWarning, { days: status.days })}</FormMessage>;
  return status.state === "none" && <FormMessage tone="error">{texts.noneWarning}</FormMessage>;
}

const ICONS = { recent: DatabaseBackup, old: TriangleAlert, none: TriangleAlert, unknown: CircleHelp };

export function BackupRow({ status, i18n }: BackupProps) {
  const texts = i18n.t.settings.backup;
  const { state } = status;
  const text = "at" in status ? whenText(status.at, i18n) : state === "none" ? texts.none : texts.unknown;
  return <ListRow icon={ICONS[state]} title={texts.title} text={text} isWarning={state === "old" || state === "none"} />;
}

function whenText(at: Date, { t, locale }: I18n): string {
  const { today, yesterday, on } = t.settings.backup;
  const time = formatDate(at, locale, { hour: "2-digit", minute: "2-digit" });
  const [day, now] = [todayInZurich(at), todayInZurich()];
  if (day === now) return fill(today, { time });
  if (day === addDays(now, -1)) return fill(yesterday, { time });
  return fill(on, { date: formatDate(at, locale, { dateStyle: "long" }), time });
}
