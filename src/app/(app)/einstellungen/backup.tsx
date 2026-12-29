import { CircleHelp, DatabaseBackup, TriangleAlert } from "lucide-react";
import type { BackupStatus } from "@/domain/backup-schedule";
import { addDays, todayInZurich } from "@/domain/dates";
import type { I18n } from "@/i18n/client";
import { GUIDE_URL } from "@/guide-url";
import { fill, formatDate } from "@/i18n/format";
import { FormMessage } from "@/ui/form-message";
import { ListRow } from "@/ui/list";
import { textLinkClass } from "@/ui/text-link";

// For administrators only: they can look on the server, and nobody else has to worry.

type BackupProps = { status: BackupStatus; isEncrypted: boolean; i18n: I18n };

/** Above everything else in the settings, once backups are missing, or if whoever finds one on a server could read it. */
export function BackupWarning({ status, isEncrypted, isOnServer, i18n: { t } }: BackupProps & { isOnServer: boolean }) {
  const texts = t.settings.backup;
  const text =
    status.state === "old" ? fill(texts.oldWarning, { days: status.days })
    : status.state === "none" ? texts.noneWarning
    : !isEncrypted && isOnServer && (
        <span className="grid justify-items-start">
          {texts.notEncryptedWarning}
          <a href={`${GUIDE_URL}backups.html#key`} rel="noreferrer" className={textLinkClass}>{texts.encryptHelp}</a>
        </span>
      );
  return text && <FormMessage tone="error">{text}</FormMessage>;
}

const ICONS = { recent: DatabaseBackup, old: TriangleAlert, none: TriangleAlert, unknown: CircleHelp };

export function BackupRow({ status, isEncrypted, i18n }: BackupProps) {
  const texts = i18n.t.settings.backup;
  const { state } = status;
  const when = "at" in status ? whenText(status.at, i18n) : state === "none" ? texts.none : texts.unknown;
  const text = (
    <>
      {when}
      {!isEncrypted && <span className="block">{texts.notEncrypted}</span>}
    </>
  );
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
