import { describe, expect, test } from "vitest";
import { MAIL_KINDS } from "@/db/schema/mail";
import { LOCALES } from "@/i18n/locale";
import { writeMail } from "@/server/mail/text";

const at = new Date("2026-12-27T22:30:00Z");

describe.each(LOCALES)("a mail in %s", (locale) => {
  test.each(MAIL_KINDS)("about %s says what happened, when and on which device, without a link", (kind) => {
    const { subject, text } = writeMail({ kind, at, device: "Firefox, Mac" }, locale);
    // A line break would start another header.
    expect(subject).toMatch(/^[^\r\n]{5,80}$/);
    expect(text).toContain("27");
    expect(text).toContain("23:30");
    expect(text).toContain("Firefox, Mac");
    // Whoever is used to links in these mails also clicks on those in a forged one.
    expect(text).not.toMatch(/https?:|www\.|\{/);
  });
});

test("a device that nobody knows is not mentioned", () => {
  expect(writeMail({ kind: "password_changed", at, device: null }, "en").text).not.toContain("Device");
});
