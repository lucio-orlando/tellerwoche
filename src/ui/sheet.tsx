"use client";

import { X } from "lucide-react";
import { Dialog as Radix } from "radix-ui";
import {
  createContext, type KeyboardEvent, type ReactNode, type Ref, type RefObject, useCallback, useContext, useEffect, useEffectEvent, useId, useLayoutEffect,
  useRef, useState,
} from "react";
import { useI18n } from "@/i18n/client";
import { dayProps } from "./day";
import { edgeClass, overlayClass } from "./dialog-styles";
import { IconButton } from "./icon-button";
import { useReturnFocus } from "./use-return-focus";

type SheetProps = {
  open: boolean;
  onClose: () => void;
  /** Only as high as what is in it, for a few things within reach of the thumb. */
  isShort?: boolean;
  /** Gets the focus afterwards, if it is there by then. Otherwise whatever has opened the sheet does. */
  focusAfter?: RefObject<HTMLElement | null>;
  children: ReactNode;
};

type Inside = {
  isLocked: RefObject<boolean>;
  /** Closes the question that is open above the sheet. */
  question: RefObject<(() => void) | null>;
  /** Asks whether what is typed may go, instead of closing the sheet. */
  ask: RefObject<(() => void) | null>;
};
const InsideContext = createContext<Inside | null>(null);

/** From the first control back to the last one or the other way, Radix moves the focus without scrolling to it. */
const showFocus = ({ key, target }: KeyboardEvent<HTMLElement>) => {
  if (key === "Tab" && target instanceof Element) (target.closest("label") ?? target).scrollIntoView({ block: "nearest" });
};

const HIGH = "@container-size/sheet h-[calc(100dvh-var(--keyboard,0px))] wide:h-[min(46rem,calc(100dvh-3rem))]";
const SHORT =
  "@container flex max-h-[calc(100dvh-var(--keyboard,0px)-max(3rem,env(safe-area-inset-top)))] rounded-t-[1.75rem] border-t wide:h-fit";

/**
 * For work that takes more than one answer. The whole screen on a phone, where it stays above the keyboard,
 * and in the middle on wide screens. It holds a `SheetHeader`, a `SheetBody`, and a `SheetFooter`
 * that is always in reach.
 *
 * The back button closes it, or only the question above it, for which it has an entry of its own in the
 * history. So links inside need `replace`: they take the place of that entry, and going back leads to the page
 * again. Only one sheet can be open at a time.
 */
export function Sheet({ open, onClose, isShort, focusAfter, children }: SheetProps) {
  const returnFocus = useReturnFocus(open);
  const isLocked = useRef(false);
  const question = useRef<(() => void) | null>(null);
  const ask = useRef<(() => void) | null>(null);
  const [inside] = useState<Inside>({ isLocked, question, ask });
  const close = () => {
    // In the moment a question appears, Radix still gives the Escape key to the sheet below it.
    if (question.current) return question.current();
    if (!isLocked.current) (ask.current ?? onClose)();
  };
  useBackButton(open, inside, onClose);
  return (
    <Radix.Root open={open} onOpenChange={(isOpen) => !isOpen && close()}>
      <Radix.Portal>
        <Radix.Overlay className={overlayClass} />
        <Radix.Content
          onKeyUp={showFocus}
          ref={useAboveKeyboard()}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            // On a phone, a field with the focus would cover half the sheet with the keyboard right away.
            if (!matchMedia("(pointer: coarse)").matches) return;
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(event) => {
            returnFocus(event);
            focusAfter?.current?.focus();
          }}
          data-short={isShort || undefined}
          className={`fixed inset-x-0 bottom-(--keyboard,0px) mx-auto animate-rise overflow-hidden bg-ground outline-none wide:inset-y-0 wide:my-auto wide:max-w-lg wide:rounded-[1.75rem] wide:border ${edgeClass} ${isShort ? SHORT : HIGH}`}
        >
          {/* With large text or on a low screen, header and footer would leave no room. Then all of it scrolls. */}
          <div className="h-full w-full scroll-py-2 overflow-y-auto overscroll-contain sheet-high:flex sheet-high:flex-col sheet-high:overflow-hidden">
            <InsideContext value={inside}>{children}</InsideContext>
          </div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

/**
 * While something is saved, nothing closes the sheet around this component, so that the answer still finds
 * what it belongs to.
 */
export function useSheetLock(isBusy: boolean) {
  const isLocked = useContext(InsideContext)?.isLocked;
  // Together with what is shown, so that the sheet can be closed as soon as it looks like that.
  useLayoutEffect(() => {
    if (!isLocked) return;
    isLocked.current = isBusy;
    return () => {
      isLocked.current = false;
    };
  }, [isLocked, isBusy]);
}

/** For a sheet with something in it that is not saved: `ask` opens a question, and null lets the sheet close. */
export function useAskBeforeClosing(ask: (() => void) | null) {
  const inside = useContext(InsideContext)?.ask;
  const isNeeded = ask !== null;
  const latest = useEffectEvent(() => ask?.());
  useEffect(() => {
    if (!inside || !isNeeded) return;
    inside.current = () => latest();
    return () => {
      inside.current = null;
    };
  }, [inside, isNeeded]);
}

/** For a dialog that asks something above a sheet: the back button and the Escape key then only close the dialog. */
export function useQuestion(isOpen: boolean, onClose: () => void) {
  const question = useContext(InsideContext)?.question;
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!question || !isOpen) return;
    question.current = () => close();
    return () => {
      question.current = null;
    };
  }, [question, isOpen]);
}

/** Gives the open sheet an entry in the history, and takes it back when the sheet is closed in another way. */
function useBackButton(open: boolean, { isLocked, question, ask }: Inside, onClose: () => void) {
  const id = useId();
  const entry = useRef<"none" | "there" | "leaving">("none");
  const push = useEffectEvent(() => {
    history.pushState({ sheet: id }, "");
    entry.current = "there";
  });
  const leave = useEffectEvent(() => {
    entry.current = "leaving";
    history.back();
  });
  // Left from a sheet that is closed: the page was loaded again, or somebody goes forward.
  const isStale = useEffectEvent(() => history.state?.sheet === id);
  useEffect(() => {
    if (entry.current === "leaving") return;
    if (open && entry.current === "none") push();
    if (!open && (entry.current === "there" || isStale())) leave();
  }, [open]);
  const move = useEffectEvent(() => {
    const before = entry.current;
    entry.current = "none";
    if (before === "there") {
      const instead = question.current ?? (isLocked.current ? null : ask.current);
      if (!isLocked.current && !instead) return onClose();
      push();
      instead?.();
    } else if (open) {
      // Opened again before the entry of the last time was gone.
      push();
    } else if (isStale()) {
      leave();
    }
  });
  useEffect(() => {
    const onMove = () => move();
    addEventListener("popstate", onMove);
    return () => removeEventListener("popstate", onMove);
  }, []);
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

type SheetHeaderProps = {
  title: string;
  /** Of the title, if it is not in the language of the app, such as a recipe. */
  lang?: string;
  /** A line above the title, such as when a meal is. */
  above?: ReactNode;
  /** The day it is about. The header is then an area in its colours, from edge to edge. */
  day?: { date: string; today: string };
  /** Such as a `DishPlate` with `size-full`. It lies in the middle, and the upper edge cuts it off. */
  picture?: ReactNode;
  /** Stands below the title and does not scroll away. */
  children?: ReactNode;
};

export function SheetHeader({ title, lang, above, day, picture, children }: SheetHeaderProps) {
  const { t } = useI18n();
  const surface = day ? "bg-day pb-5 sheet-low:pb-3 text-on-day" : "border-b border-line pb-3";
  const size = day ? "text-dish @max-[20rem]:text-lg sheet-low:py-0 sheet-low:text-row" : "text-lg";
  return (
    // A short sheet does not reach the notch.
    <div {...(day && dayProps(day.date, day.today))} className={`shrink-0 overflow-hidden px-4 pt-safe-3 in-data-short:pt-3 wide:px-6 wide:pt-5 ${surface}`}>
      <div className="relative grid grid-cols-[minmax(0,1fr)] gap-3">
        {picture && (
          <div className="mx-auto flex aspect-2/1 min-h-0 w-[min(20.5rem,35cqh,80cqw)] items-end sheet-low:hidden">
            <div className="aspect-square w-full shrink-0">{picture}</div>
          </div>
        )}
        <div className={`flex min-h-11 flex-col justify-center sheet-low:pr-13 ${picture ? "" : "pr-13"}`}>
          {above && <p className="font-medium hyphens-auto first-letter:uppercase">{above}</p>}
          <Radix.Title lang={lang} className={`py-1 wrap-anywhere hyphens-auto @max-[16rem]:text-row @max-[16rem]:[hyphenate-limit-chars:8_3_3] ${size}`}>
            {title}
          </Radix.Title>
        </div>
        <div className="absolute top-0 right-0">
          <Radix.Close asChild>
            <IconButton look={day ? "filled" : "quiet"} label={t.actions.close} icon={X} />
          </Radix.Close>
        </div>
        {children}
      </div>
    </div>
  );
}

/** What is in it waits for a moment, but it scrolls at once: a second, hasty tap must not mark a meal as cooked. */
export function SheetBody({ children }: { children: ReactNode }) {
  return <div className="*:animate-calm scroll-pt-2 scroll-pb-6 px-4 py-5 sheet-high:min-h-0 sheet-high:grow sheet-high:overflow-y-auto sheet-high:overscroll-contain wide:px-6">{children}</div>;
}

type SheetFooterProps = {
  /**
   * There is no button yet. Then what is last in it keeps the room for one, or the button would appear below the finger
   * that has just changed something. What scrolls fades out above it.
   */
  isEmpty?: boolean;
  children: ReactNode;
};

/** As high as with its line, which forced colours would show even if it were see-through. */
const EMPTY_FOOTER =
  "pt-[calc(0.75rem+1px)] before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:hidden before:h-6 before:bg-linear-to-t before:from-ground sheet-high:before:block sheet-high:*:last:min-h-13";

/** Waits as well: some of its buttons delete something without a question. */
export function SheetFooter({ isEmpty, children }: SheetFooterProps) {
  return (
    <div className={`relative grid animate-calm gap-3 px-4 pb-safe-3 wide:px-6 wide:pb-5 ${isEmpty ? EMPTY_FOOTER : "border-t border-line pt-3"}`}>
      {children}
    </div>
  );
}
