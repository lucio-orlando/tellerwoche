"use client";

import { type Ref, useState } from "react";
import { useTimedAction } from "@/forms/use-timed-action";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { UndoNote } from "@/ui/undo-note";
import { undoTakeOverAction, type UndoState } from "./take-over-actions";

type TakenNoteProps = {
  /** The meals that were taken over. */
  mealIds: string[];
  /** For the focus: the keyboard would have to pass the whole week to get here. */
  undoButton: Ref<HTMLButtonElement>;
  onUndone: (result: NonNullable<UndoState["undone"]>) => void;
  onClose: () => void;
};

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
    <UndoNote
      text={plural(t.takeOver.done, mealIds.length, locale)}
      label={t.takeOver.undo}
      isBusy={isBusy}
      problem={hasFailed ? t.takeOver.undoUnconfirmed : undefined}
      button={undoButton}
      onUndo={() => void undo()}
      onClose={onClose}
    />
  );
}
