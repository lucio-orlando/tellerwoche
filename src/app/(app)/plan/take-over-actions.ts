"use server";

import { refresh } from "next/cache";
import { answer, type FormState, text } from "@/forms/form-state";
import { sentJson } from "@/forms/sent-json";
import { requireMember } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { NoServingsError, RecipeArchivedError } from "@/server/plan";
import { takeOver, type TakeOverInput, undoTakeOver } from "@/server/take-over";

/** `taken` are the meals that are there now. */
export type TakeOverState = FormState & { taken?: string[] };
/** `kept` counts those that stay, because something about them has changed. */
export type UndoState = FormState & { undone?: { removed: number; kept: number } };

/** Something is not as it was when the sheet was opened. */
const OUTDATED = [ConflictError, NotFoundError, RecipeArchivedError, NoServingsError];
/** More than `MAX_TAKEN` meals need. The server checks every value of what is sent. */
const sent = sentJson(50_000);

export async function takeOverAction(_previous: TakeOverState, form: FormData): Promise<TakeOverState> {
  const ctx = await requireMember();
  return answer<TakeOverState>(async () => {
    try {
      const taken = await takeOver(ctx, sent.parse(text(form, "request")) as TakeOverInput);
      refresh();
      return { taken };
    } catch (error) {
      if (!OUTDATED.some((kind) => error instanceof kind)) throw error;
      refresh();
      return { error: "takeOverChanged" };
    }
  });
}

export async function undoTakeOverAction(_previous: UndoState, form: FormData): Promise<UndoState> {
  const ctx = await requireMember();
  return answer<UndoState>(async () => {
    const undone = await undoTakeOver(ctx, sent.parse(text(form, "mealIds")) as string[]);
    refresh();
    return { undone };
  });
}
