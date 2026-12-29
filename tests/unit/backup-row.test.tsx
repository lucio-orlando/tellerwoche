import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { BackupRow, BackupWarning } from "@/app/(app)/einstellungen/backup";
import type { BackupStatus } from "@/domain/backup-schedule";
import { GUIDE_URL } from "@/guide-url";
import { messages } from "@/messages";

const i18n = { locale: "en", t: messages.en } as const;
const texts = messages.en.settings.backup;
const recent: BackupStatus = { state: "recent", at: new Date() };
const row = (isEncrypted: boolean, status: BackupStatus = recent) => renderToStaticMarkup(<BackupRow {...{ status, isEncrypted, i18n }} />);
const warning = (protection: { isEncrypted: boolean; isOnServer: boolean }, status: BackupStatus = recent) =>
  renderToStaticMarkup(<BackupWarning {...{ status, i18n, ...protection }} />);

describe("whether backups are encrypted", () => {
  test("only what is wrong is mentioned", () => {
    expect(row(true)).not.toContain(texts.notEncrypted);
    expect(row(false)).toContain(texts.notEncrypted);
    expect(row(false)).toContain("Last one today");
  });

  test("on a server, readable backups are worth a warning", () => {
    expect(warning({ isEncrypted: false, isOnServer: true })).toContain(texts.notEncryptedWarning);
    expect(warning({ isEncrypted: false, isOnServer: true })).toMatch(new RegExp(`<a [^>]*href="${GUIDE_URL}backups.html#key"[^>]*>${texts.encryptHelp}</a>`));
    expect(warning({ isEncrypted: false, isOnServer: false })).toBe("");
    expect(warning({ isEncrypted: true, isOnServer: true })).toBe("");
  });

  test("no backup at all is worse than a readable one", () => {
    const text = warning({ isEncrypted: false, isOnServer: true }, { state: "none" });
    expect(text).toContain(texts.noneWarning);
    expect(text).not.toContain(texts.notEncryptedWarning);
  });
});
