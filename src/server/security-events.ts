import { lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { person } from "@/db/schema/people";
import { securityEvent } from "@/db/schema/security";

export type SecurityEventType =
  | "login"
  | "login_failed"
  | "second_factor_failed"
  | "recovery_code_used"
  | "confirmation_failed"
  | "limit_reached"
  | "refresh_reused"
  | "two_factor_enabled"
  | "two_factor_disabled"
  | "recovery_codes_renewed"
  | "password_changed"
  | "password_reset"
  | "invitation_created"
  | "invitation_used"
  | "reset_link_created";

const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Notes a security event for 90 days. It must never carry secrets. That includes the email of an
 * unknown login, because people sometimes type their password into that field.
 */
export async function recordEvent(
  type: SecurityEventType,
  { userId, address }: { userId?: string; address?: string | null } = {},
): Promise<void> {
  const now = new Date();
  await db.delete(securityEvent).where(lt(securityEvent.createdAt, new Date(now.getTime() - KEEP_MS)));
  await db.insert(securityEvent).values({
    type,
    userId,
    householdId: userId && sql`(select ${person.householdId} from ${person} where ${person.userId} = ${userId})`,
    address,
    createdAt: now,
  });
}
