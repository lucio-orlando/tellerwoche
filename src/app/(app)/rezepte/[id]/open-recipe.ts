import { notFound } from "next/navigation";
import type { MemberCtx } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { idInput } from "@/server/ids";
import { getRecipe, type RecipeView } from "@/server/recipes";

/** The recipe of this address, or the page that says that there is none. */
export async function openRecipe(ctx: MemberCtx, params: Promise<{ id: string }>): Promise<RecipeView> {
  const id = idInput.safeParse((await params).id);
  if (!id.success) notFound();
  try {
    return await getRecipe(ctx, id.data);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}
