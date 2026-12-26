import { and, desc, eq, gt } from "drizzle-orm";
import { db } from "@/db/client";
import { session } from "@/db/schema/auth";
import type { MemberCtx } from "./ctx";
import { idInput } from "./ids";
import { recordEvent } from "./security-events";
import { endSessions } from "./session";
import { lockUser } from "./user-lock";

export type Device = { id: string; userAgent: string | null; signedInAt: Date; lastSeenAt: Date; current: boolean };

/**
 * The devices on which this person is signed in, each with the browser that last renewed the session. `lastSeenAt` is
 * accurate to about 15 minutes.
 */
export async function listDevices(ctx: MemberCtx): Promise<Device[]> {
  const sessions = await db
    .select()
    .from(session)
    .where(and(eq(session.userId, ctx.userId), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.rotatedAt));
  return sessions.map(({ id, userAgent, createdAt, rotatedAt }) => ({
    id,
    userAgent,
    signedInAt: createdAt,
    lastSeenAt: rotatedAt,
    current: id === ctx.sessionId,
  }));
}

export async function endDevice(ctx: MemberCtx, id: string): Promise<void> {
  const sessionId = idInput.parse(id);
  await db.transaction(async (tx) => {
    await lockUser(tx, ctx.userId);
    const ended = await tx
      .delete(session)
      .where(and(eq(session.id, sessionId), eq(session.userId, ctx.userId)))
      .returning({ id: session.id });
    if (ended.length > 0) await recordEvent(tx, "device_ended", { userId: ctx.userId });
  });
}

export async function endOtherDevices(ctx: MemberCtx): Promise<void> {
  await db.transaction(async (tx) => {
    await lockUser(tx, ctx.userId);
    const ended = await endSessions(tx, ctx.userId, ctx.sessionId);
    if (ended > 0) await recordEvent(tx, "other_devices_ended", { userId: ctx.userId });
  });
}
