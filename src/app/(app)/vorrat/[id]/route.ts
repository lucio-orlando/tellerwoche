import { currentMember } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { idInput } from "@/server/ids";
import { getPantryFood, type PantryDetails } from "@/server/pantry";

/** One food with its last changes, for the sheet that is open already. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json(null, { status: 401 });
  const id = idInput.safeParse((await params).id);
  if (!id.success) return Response.json(null, { status: 404 });
  try {
    return Response.json((await getPantryFood(ctx, id.data)) satisfies PantryDetails);
  } catch (error) {
    if (error instanceof NotFoundError) return Response.json(null, { status: 404 });
    throw error;
  }
}
