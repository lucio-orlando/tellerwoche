import { and, gt, isNull, or } from "drizzle-orm";
import { db } from "@/db/client";
import { mail } from "@/db/schema/mail";
import { env } from "@/env";

export type MailState = "off" | "on" | "failing";

/** Whether mails are sent, for administrators. One that was given up counts until another gets through. */
export async function mailState(): Promise<MailState> {
  if (!env.SMTP_URL) return "off";
  return (await db.$count(mail, and(isNull(mail.sentAt), or(gt(mail.failures, 0), isNull(mail.dueAt))))) > 0 ? "failing" : "on";
}
