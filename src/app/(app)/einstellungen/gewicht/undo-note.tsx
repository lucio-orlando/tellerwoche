"use client";

import { X } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import type { ErrorCode } from "@/messages";
import type { SendChange } from "./use-weight-change";

type UndoNoteProps = {
  text: string;
  /** Gets the focus, as the keyboard would have to pass the whole page to get here. */
  button: RefObject<HTMLButtonElement | null>;
  onUndo: () => ReturnType<SendChange>;
  /** It is taken back, or can no longer be. `text` says which. */
  onUndone: (text: string) => void;
  onClose: () => void;
};

const buttonClass = "pointer-events-auto min-h-11 rounded-control outline-ground";

/** Says what has changed, and takes it back. It looks like the note after a week was taken over, and stays as long. */
export function UndoNote({ text, button, onUndo, onUndone, onClose }: UndoNoteProps) {
  const { t } = useI18n();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  useEffect(() => button.current?.focus(), [button]);
  const undo = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    const answer = await onUndo();
    if (answer === "leaving") return;
    setIsBusy(false);
    if (!("error" in answer)) onUndone(t.weight.undone);
    else if (answer.error === "conflict") onUndone(t.weight.undoTooLate);
    else setError(answer.error);
  };
  return (
    <div className="flex max-w-full animate-rise items-center rounded-control bg-ink py-1 pr-1 pl-3.5 font-medium text-ground">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3">
        <p className="py-2">{text}</p>
        <button
          ref={button}
          type="button"
          aria-disabled={isBusy || undefined}
          onClick={() => void undo()}
          className={`${buttonClass} underline underline-offset-4 aria-disabled:opacity-60`}
        >
          {t.weight.undo}
        </button>
        {error && <p className="basis-full pb-2 text-sm">{error === "unconfirmed" ? t.weight.undoUnconfirmed : t.errors[error]}</p>}
      </div>
      <button type="button" aria-label={t.actions.close} onClick={onClose} className={`${buttonClass} grid min-w-11 shrink-0 place-items-center`}>
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
