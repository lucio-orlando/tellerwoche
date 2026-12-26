"use client";

import { X } from "lucide-react";
import { type Ref, useState } from "react";
import { useTimedAction } from "@/forms/use-timed-action";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { NOTE } from "@/ui/notes";
import { undoTakeOverAction, type UndoState } from "./take-over-actions";

type TakenNoteProps = {
  /** The meals that were taken over. */
  mealIds: string[];
  /** For the focus: the keyboard would have to pass the whole week to get here. */
  undoButton: Ref<HTMLButtonElement>;
  onUndone: (result: NonNullable<UndoState["undone"]>) => void;
  onClose: () => void;
};

const buttonClass = "min-h-11 rounded-control outline-ground";

/**
 * Says how many meals were taken over, and takes them back. It stays until somebody closes it, also while they look
 * at the meals or change some, as there is no other way to undo so much at once.
 */
export function TakenNote({ mealIds, undoButton, onUndone, onClose }: TakenNoteProps) {
  const { t, locale } = useI18n();
  const timed = useTimedAction();
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const undo = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setHasFailed(false);
    const answer = await timed(undoTakeOverAction, { mealIds: JSON.stringify(mealIds) });
    if (answer === "leaving") return;
    setIsBusy(false);
    if ("undone" in answer && answer.undone) onUndone(answer.undone);
    else setHasFailed(true);
  };
  return (
    <div className={`${NOTE} flex max-w-full items-center bg-ink py-1 pr-1 pl-3.5 font-medium text-ground @max-[15rem]:flex-wrap @max-[15rem]:justify-between @max-[15rem]:py-0.5 @max-[15rem]:pl-3 @max-[15rem]:text-sm`}>
      {/* With large text, the words need the whole width, and the cross goes beside the button. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 @max-[15rem]:contents">
        <p className="py-2 @max-[15rem]:basis-full">{plural(t.takeOver.done, mealIds.length, locale)}</p>
        <button
          ref={undoButton}
          type="button"
          aria-disabled={isBusy || undefined}
          onClick={() => void undo()}
          className={`${buttonClass} underline underline-offset-4 aria-disabled:opacity-60`}
        >
          {t.takeOver.undo}
        </button>
        {hasFailed && <p className="order-last basis-full pb-2 text-sm">{t.takeOver.undoUnconfirmed}</p>}
      </div>
      <button type="button" aria-label={t.actions.close} onClick={onClose} className={`${buttonClass} grid min-w-11 shrink-0 place-items-center`}>
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
