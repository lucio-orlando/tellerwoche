"use client";

import { X } from "lucide-react";
import { Dialog as Radix } from "radix-ui";
import type { ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { contentClass, overlayClass } from "./dialog-styles";
import { IconButton } from "./icon-button";
import { useReturnFocus } from "./use-return-focus";

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text: string;
  children: ReactNode;
};

export function Dialog({ open, onOpenChange, title, text, children }: DialogProps) {
  const { t } = useI18n();
  const returnFocus = useReturnFocus(open);
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className={overlayClass} />
        <Radix.Content className={contentClass} onCloseAutoFocus={returnFocus}>
          <Radix.Title className="pr-12 text-lg">{title}</Radix.Title>
          <Radix.Description className="text-muted">{text}</Radix.Description>
          {children}
          {/* Last, so that the first field gets the focus. */}
          <div className="absolute top-4 right-4">
            <Radix.Close asChild>
              <IconButton look="quiet" label={t.actions.close} icon={X} />
            </Radix.Close>
          </div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
