"use client";

import { AlertDialog } from "radix-ui";
import { useI18n } from "@/i18n/client";
import { Button } from "./button";
import { contentClass, overlayClass } from "./dialog-styles";
import { useQuestion } from "./sheet";
import { useReturnFocus } from "./use-return-focus";

type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** An empty line starts a new paragraph. */
  text: string;
  /** Names the action, such as "Remove person". */
  confirm: string;
  /** The safe way out, if that is more than to cancel. */
  cancel?: string;
  /** "danger" where something is lost, "primary" where it is only worth a second thought. */
  tone: "danger" | "primary";
  onConfirm: () => void;
};

/** Asks before something that cannot simply be undone. A tap beside it does not close it. */
export function ConfirmDialog({ open, onOpenChange, title, text, confirm, cancel, tone, onConfirm }: ConfirmDialogProps) {
  const { t } = useI18n();
  const returnFocus = useReturnFocus(open);
  useQuestion(open, () => onOpenChange(false));
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlayClass} />
        <AlertDialog.Content className={contentClass} onCloseAutoFocus={returnFocus}>
          <AlertDialog.Title className="text-lg">{title}</AlertDialog.Title>
          <AlertDialog.Description className="whitespace-pre-line text-muted">{text}</AlertDialog.Description>
          {/* The safe one is where the thumb is. A second, hasty tap answers nothing, as nobody has read the question by then. */}
          <div className="mt-2 flex animate-calm flex-col-reverse gap-3 wide:grid wide:grid-cols-2">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary">{cancel ?? t.actions.cancel}</Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button variant={tone} onClick={onConfirm}>
                {confirm}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
