import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { describeError } from "@/server/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Health check failed:", describeError(error));
    return Response.json({ ok: false }, { status: 503 });
  }
}
