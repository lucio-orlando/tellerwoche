import { currentMember, type MemberCtx } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { idInput } from "@/server/ids";

const HEADERS = {
  "Content-Type": "image/webp",
  "X-Content-Type-Options": "nosniff",
  // An ID always leads to the same picture. Only the browser may keep it, not a proxy on the way.
  "Cache-Control": "private, max-age=31536000, immutable",
};

const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export type PictureParams = { params: Promise<{ id: string }> };

/** A picture of the member's household. To everyone else it does not exist. */
export async function respondWith(
  load: (ctx: MemberCtx, id: string) => Promise<Buffer<ArrayBuffer>>,
  { params }: PictureParams,
): Promise<Response> {
  const ctx = await currentMember();
  const id = idInput.safeParse((await params).id);
  if (!ctx || !id.success) return notFound();
  try {
    return new Response(await load(ctx, id.data), { headers: HEADERS });
  } catch (error) {
    if (error instanceof NotFoundError) return notFound();
    throw error;
  }
}
