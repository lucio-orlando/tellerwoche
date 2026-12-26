"use client";

import { X } from "lucide-react";
import { Dialog as Radix } from "radix-ui";
import { type ReactNode, type Ref, useCallback } from "react";
import { useI18n } from "@/i18n/client";
import { overlayClass } from "./dialog-styles";
import { IconButton } from "./icon-button";
import { useReturnFocus } from "./use-return-focus";

type SheetProps = { open: boolean; onClose: () => void; children: ReactNode };

/**
 * For work that takes more than one answer. Nearly the whole screen on a phone, where it stays above the
 * keyboard, and in the middle on wide screens. It holds a `SheetHeader`, a `SheetBody`, and a `SheetFooter`
 * that is always in reach.
 */
export function Sheet({ open, onClose, children }: SheetProps) {
  const returnFocus = useReturnFocus(open);
  return (
    <Radix.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Radix.Portal>
        <Radix.Overlay className={`${overlayClass} z-30`} />
        <Radix.Content
          ref={useAboveKeyboard()}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            // On a phone, a field with the focus would cover half the sheet with the keyboard right away.
            if (!matchMedia("(pointer: coarse)").matches) return;
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={returnFocus}
          className="fixed inset-x-0 bottom-(--keyboard,0px) z-30 mx-auto flex h-[calc(100dvh-var(--keyboard,0px)-max(0.75rem,env(safe-area-inset-top)))] animate-rise flex-col overflow-hidden rounded-t-card bg-surface outline-none wide:inset-y-0 wide:my-auto wide:h-[min(46rem,calc(100dvh-3rem))] wide:max-w-lg wide:rounded-card"
        >
          {children}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

/** The keyboard of a phone lies over the page without changing its size. This tells how much it covers. */
function useAboveKeyboard(): Ref<HTMLDivElement> {
  return useCallback((sheet: HTMLDivElement | null) => {
    const viewport = window.visualViewport;
    if (!sheet || !viewport) return;
    const measure = () => {
      // Somebody who zooms in sees less as well, but there is no keyboard.
      const covered = viewport.scale === 1 ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop) : 0;
      sheet.style.setProperty("--keyboard", `${Math.round(covered)}px`);
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, []);
}

/** `children` stands below the title and does not scroll away. */
export function SheetHeader({ title, lang, children }: { title: string; lang?: string; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3 border-b-2 border-ground px-4 pt-3 pb-3 wide:px-6 wide:pt-5">
      <div className="flex items-start justify-between gap-2">
        <Radix.Title lang={lang} className="py-2 text-lg">
          {title}
        </Radix.Title>
        <div className="-mr-2">
          <Radix.Close asChild>
            <IconButton label={t.actions.close} icon={X} />
          </Radix.Close>
        </div>
      </div>
      {children}
    </div>
  );
}

export function SheetBody({ children }: { children: ReactNode }) {
  return <div className="min-h-0 grow overflow-y-auto overscroll-contain px-4 py-4 wide:px-6">{children}</div>;
}

export function SheetFooter({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 border-t-2 border-ground px-4 pt-3 pb-safe-3 wide:px-6 wide:pb-5">{children}</div>;
}
