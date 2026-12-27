import { and, asc, count, eq, gt, isNull, lt, lte } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { mail } from "@/db/schema/mail";
import { chooseLocale } from "@/i18n/locale";
import type { MailKind } from "./queue";
import { describeRefusal, sendMail } from "./send";
import { writeMail } from "./text";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Longer than a day, as those that were sent count towards the limits of a day. */
const KEEP_MS = 2 * DAY_MS;

/** After each attempt that failed. The last one goes for all further ones. */
const WAITS_MS = [1, 5, 30, 120, 360, 720].map((minutes) => minutes * MINUTE_MS);

/** Somebody who can cause mails again and again must not be able to bury the one that counts, or fill a mailbox. */
const PER_DAY = 10;
const ONCE_A_DAY: MailKind[] = ["login_unfinished", "password_known", "backup_missing"];

type Mail = typeof mail.$inferSelect;

/** Sends what is due, one after the other. Only one process of the app does this, so nothing is sent twice. */
export async function sendDueMails(): Promise<void> {
  const old = await db
    .delete(mail)
    .where(lt(mail.createdAt, new Date(Date.now() - KEEP_MS)))
    .returning({ sentAt: mail.sentAt });
  const lost = old.filter(({ sentAt }) => !sentAt).length;
  if (lost > 0) console.error(`${lost} mails could not be sent for two days and are given up.`);

  const due = await db
    .select()
    .from(mail)
    .where(and(isNull(mail.sentAt), lte(mail.dueAt, new Date())))
    .orderBy(asc(mail.dueAt));
  for (const entry of due) await send(entry);
}

async function send(entry: Mail): Promise<void> {
  const { id, userId, kind, device, createdAt, failures } = entry;
  const [to] = await db.select({ email: user.email, locale: user.locale }).from(user).where(eq(user.id, userId));
  if (!to || (await isEnough(entry))) {
    await db.delete(mail).where(eq(mail.id, id));
    return;
  }
  try {
    const written = writeMail({ kind, at: createdAt, device }, chooseLocale({ stored: to.locale }));
    await sendMail({ to: to.email, ...written });
  } catch (error) {
    console.error("A mail could not be sent and is tried again later:", describeRefusal(error));
    const wait = WAITS_MS[Math.min(failures, WAITS_MS.length - 1)]!;
    await db.update(mail).set({ failures: failures + 1, dueAt: new Date(Date.now() + wait) }).where(eq(mail.id, id));
    return;
  }
  await db.update(mail).set({ sentAt: new Date() }).where(eq(mail.id, id));
}

async function isEnough({ userId, kind }: Mail): Promise<boolean> {
  const since = new Date(Date.now() - DAY_MS);
  const [sent] = await db
    .select({ count: count() })
    .from(mail)
    .where(and(eq(mail.userId, userId), eq(mail.kind, kind), gt(mail.sentAt, since)));
  return sent!.count >= (ONCE_A_DAY.includes(kind) ? 1 : PER_DAY);
}
