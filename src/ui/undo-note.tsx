"use client";

import { X } from "lucide-react";
import type { Ref } from "react";
import { useI18n } from "@/i18n/client";
import { NOTE } from "./notes";
import { noteLinkClass } from "./text-link";

type UndoNoteProps = {
  /** What has changed. */
  text: string;
  /** On the button that takes it back. */
  label: string;
  isBusy: boolean;
  /** Why it could not be taken back. */
  problem?: string;
  /** For the focus: the keyboard would have to pass the whole page to get here. */
  button: Ref<HTMLButtonElement>;
  onUndo: () => void;
  onClose: () => void;
};

/** With large text, both have to fit beside each other on a small phone. */
const LOWER = "@max-[15rem]:min-h-[max(44px,2.25rem)]";

/** Says what has changed and offers to take it back, until somebody closes it. It belongs into a `DoneNote`. */
export function UndoNote({ text, label, isBusy, problem, button, onUndo, onClose }: UndoNoteProps) {
  const { t } = useI18n();
  return (
    <div className={`${NOTE} flex max-w-full items-center py-1 pr-1.5 pl-5 font-medium @max-[15rem]:flex-wrap @max-[15rem]:justify-between @max-[15rem]:py-0.5 @max-[15rem]:pl-4 @max-[15rem]:text-sm`}>
      {/* With large text, the words need the whole width, and the cross goes beside the button. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 @max-[15rem]:contents">
        <p className="py-2 @max-[15rem]:basis-full @max-[15rem]:pb-0">{text}</p>
        <button
          ref={button}
          type="button"
          aria-disabled={isBusy || undefined}
          onClick={onUndo}
          className={`${noteLinkClass} ${LOWER} aria-disabled:opacity-60`}
        >
          {label}
        </button>
        {problem && <p className="order-last basis-full pb-2 text-sm">{problem}</p>}
      </div>
      <button type="button" aria-label={t.actions.close} onClick={onClose} className={`grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full outline-ground ${LOWER} @max-[15rem]:min-w-[max(44px,2.25rem)]`}>
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
