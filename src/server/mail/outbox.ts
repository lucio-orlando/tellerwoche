import { and, asc, count, eq, gt, isNotNull, isNull, lt, lte, ne } from "drizzle-orm";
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

/** Between two attempts. In between, each wait is as long as the mail is old, so they get rarer by themselves. */
const SHORTEST_WAIT_MS = MINUTE_MS;
const LONGEST_WAIT_MS = 12 * 60 * MINUTE_MS;

/** Somebody who can cause mails again and again must not be able to bury the one that counts, or fill a mailbox. */
const PER_DAY = 10;
const FEWER_PER_DAY: Partial<Record<MailKind, number>> = { login_unfinished: 3, password_known: 1, backup_missing: 1 };

type Mail = typeof mail.$inferSelect;

/**
 * Sends what is due, one after the other. Only one process of the app does this, so nothing is sent twice, unless it
 * is killed between the sending and the note about it.
 */
export async function sendDueMails(): Promise<void> {
  await forgetOldMails();
  const due = await db
    .select()
    .from(mail)
    .where(and(isNull(mail.sentAt), lte(mail.dueAt, new Date())))
    .orderBy(asc(mail.dueAt));
  for (const entry of due) await send(entry);
}

async function forgetOldMails(): Promise<void> {
  const before = new Date(Date.now() - KEEP_MS);
  await db.delete(mail).where(lt(mail.sentAt, before));
  const lost = await db
    .update(mail)
    .set({ dueAt: null })
    .where(and(isNull(mail.sentAt), isNotNull(mail.dueAt), lt(mail.createdAt, before)))
    .returning({ id: mail.id });
  if (lost.length === 0) return;
  console.error(`${lost.length} mails could not be sent for two days and are given up.`);
  // These stay for the settings, which would otherwise say that all is well. One of them is enough.
  await db.delete(mail).where(and(isNull(mail.dueAt), isNull(mail.sentAt), ne(mail.id, lost[0]!.id)));
}

async function send(entry: Mail): Promise<void> {
  const { id, userId, kind, device, createdAt, failures } = entry;
  const [to] = await db.select({ email: user.email, locale: user.locale }).from(user).where(eq(user.id, userId));
  if (!to || (await isEnough(entry))) {
    await db.delete(mail).where(eq(mail.id, id));
    return;
  }
  // Before it is sent. If the note about it fails afterwards, the same mail would otherwise go out again and again.
  const wait = Math.min(Math.max(Date.now() - createdAt.getTime(), SHORTEST_WAIT_MS), LONGEST_WAIT_MS);
  await db.update(mail).set({ dueAt: new Date(Date.now() + wait) }).where(eq(mail.id, id));
  try {
    const written = writeMail({ kind, at: createdAt, device }, chooseLocale({ stored: to.locale }));
    await sendMail({ to: to.email, ...written });
  } catch (error) {
    console.error("A mail could not be sent and is tried again later:", describeRefusal(error));
    await db.update(mail).set({ failures: failures + 1 }).where(eq(mail.id, id));
    return;
  }
  await db.update(mail).set({ sentAt: new Date() }).where(eq(mail.id, id));
  await db.delete(mail).where(and(isNull(mail.dueAt), isNull(mail.sentAt)));
}

async function isEnough({ userId, kind }: Mail): Promise<boolean> {
  const since = new Date(Date.now() - DAY_MS);
  const [sent] = await db
    .select({ count: count() })
    .from(mail)
    .where(and(eq(mail.userId, userId), eq(mail.kind, kind), gt(mail.sentAt, since)));
  return sent!.count >= (FEWER_PER_DAY[kind] ?? PER_DAY);
}
