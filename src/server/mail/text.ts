import { formatDate, labelled } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/messages";
import type { MailKind } from "./queue";

export type News = { kind: MailKind; at: Date; device: string | null };

/** Says what happened, when and on which device. The rest is in the app: mails lie around on servers of others. */
export function writeMail({ kind, at, device }: News, locale: Locale): { subject: string; text: string } {
  const { about, when, device: on, noLinks } = messages[locale].mail;
  const { subject, text } = about[kind];
  const time = formatDate(at, locale, { dateStyle: "long", timeStyle: "short" }).replaceAll("\u00a0", " ");
  const facts = [labelled(when, time, locale), ...(device ? [labelled(on, device, locale)] : [])];
  return { subject, text: [subject, text, facts.join("\n"), noLinks].join("\n\n") };
}
