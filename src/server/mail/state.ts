import { and, gt, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { mail } from "@/db/schema/mail";
import { env } from "@/env";

export type MailState = "off" | "on" | "failing";

/** Whether mails are sent, for administrators. */
export async function mailState(): Promise<MailState> {
  if (!env.SMTP_URL) return "off";
  return (await db.$count(mail, and(isNull(mail.sentAt), gt(mail.failures, 0)))) > 0 ? "failing" : "on";
}
