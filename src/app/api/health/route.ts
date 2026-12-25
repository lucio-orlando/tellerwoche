import { sql } from "drizzle-orm";
import { db } from "@/db/client";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true });
  } catch (error) {
    // Drizzle wraps the driver's error, and only the cause says what went wrong.
    const cause = error instanceof Error ? (error.cause ?? error) : error;
    console.error("Health check failed:", cause instanceof Error ? cause.message : String(cause));
    return Response.json({ ok: false }, { status: 503 });
  }
}
