import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { db, Transaction } from "@/db/client";
import { type MAIL_KINDS, mail } from "@/db/schema/mail";
import { person } from "@/db/schema/people";
import { deviceName } from "@/domain/device-name";
import { env } from "@/env";

export type MailKind = (typeof MAIL_KINDS)[number];

type News = {
  at: Date;
  userAgent?: string | null;
  /** Later than at once, for what may still turn out to be no news. */
  dueAt?: Date;
};

/**
 * Leaves mails for src/server/mail/outbox.ts, which sends them. Pass the transaction of what happened: then there is
 * no mail without it and it does not wait for a mail server. Without one in the settings, nothing is kept.
 */
export async function queueMail(
  executor: Pick<typeof db, "insert">,
  kind: MailKind,
  userIds: string[],
  { at, userAgent = null, dueAt = at }: News,
): Promise<string | undefined> {
  if (!env.SMTP_URL || userIds.length === 0) return undefined;
  const [first] = await executor
    .insert(mail)
    .values(userIds.map((userId) => ({ userId, kind, device: deviceName(userAgent), createdAt: at, dueAt })))
    .returning({ id: mail.id });
  return first!.id;
}

/**
 * After a new password. What was said about the old one, or still waits, must not use up the mails of the day, as it is
 * much worse if somebody knows the new one as well. One that was given up stays, see outbox.ts. The caller has locked
 * the user.
 */
export async function forgetPasswordMails(tx: Transaction, userId: string): Promise<void> {
  const about: MailKind[] = ["login_unfinished", "password_known"];
  await tx.delete(mail).where(and(eq(mail.userId, userId), inArray(mail.kind, about), isNotNull(mail.dueAt)));
}

/** The logins with admin rights, in one household or in all of them. */
export async function administrators(executor: Pick<typeof db, "select">, householdId?: string): Promise<string[]> {
  const inHousehold = householdId ? eq(person.householdId, householdId) : undefined;
  const found = await executor
    .select({ userId: person.userId })
    .from(person)
    .where(and(eq(person.role, "admin"), isNotNull(person.userId), inHousehold));
  return found.map(({ userId }) => userId!);
}
