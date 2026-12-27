"use client";

import { type RefObject, useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import type { BrowserMessages, ErrorCode } from "@/messages";
import { UndoNote } from "@/ui/undo-note";
import type { SendChange } from "./use-weight-change";

type ChangedNoteProps = {
  text: string;
  button: RefObject<HTMLButtonElement | null>;
  onUndo: () => ReturnType<SendChange>;
  /** It is taken back, or can no longer be. `text` says which. */
  onUndone: (text: string) => void;
  onClose: () => void;
};

/** Says which weight has changed, and takes it back. */
export function ChangedNote({ text, button, onUndo, onUndone, onClose }: ChangedNoteProps) {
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
    else if (answer.error === "weightChanged") onUndone(t.weight.undoTooLate);
    else setError(answer.error);
  };
  return (
    <UndoNote
      text={text}
      label={t.weight.undo}
      isBusy={isBusy}
      problem={error ? problemText(error, t) : undefined}
      button={button}
      onUndo={() => void undo()}
      onClose={onClose}
    />
  );
}

/** The usual texts speak of a form to send again, which is not what somebody has in front of them here. */
function problemText(error: ErrorCode, t: BrowserMessages): string {
  if (error === "unconfirmed") return t.weight.undoUnconfirmed;
  return error === "signedOut" ? t.stock.signedOut : t.errors[error];
}
