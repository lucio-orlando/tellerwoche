import { and, desc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { session } from "@/db/schema/auth";
import type { MemberCtx } from "./ctx";
import { endSessions } from "./session";
import { lockUser } from "./user-lock";

export type Device = { id: string; userAgent: string | null; signedInAt: Date; lastSeenAt: Date; current: boolean };

/** The devices on which this person is signed in. `lastSeenAt` is accurate to about 15 minutes. */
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
  await db.delete(session).where(and(eq(session.id, z.uuid().parse(id)), eq(session.userId, ctx.userId)));
}

export async function endOtherDevices(ctx: MemberCtx): Promise<void> {
  await db.transaction(async (tx) => {
    await lockUser(tx, ctx.userId);
    await endSessions(tx, ctx.userId, ctx.sessionId);
  });
}
