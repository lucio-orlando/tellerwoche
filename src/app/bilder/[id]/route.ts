import { currentMember } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { idInput } from "@/server/ids";
import { loadImage } from "@/server/import/images";

const HEADERS = {
  "Content-Type": "image/webp",
  "X-Content-Type-Options": "nosniff",
  // An ID always leads to the same picture. Only the browser may keep it, not a proxy on the way.
  "Cache-Control": "private, max-age=31536000, immutable",
};

const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/** A picture of the member's household. To everyone else it does not exist. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ctx = await currentMember();
  const id = idInput.safeParse((await params).id);
  if (!ctx || !id.success) return notFound();
  try {
    return new Response(await loadImage(ctx, id.data), { headers: HEADERS });
  } catch (error) {
    if (error instanceof NotFoundError) return notFound();
    throw error;
  }
}
