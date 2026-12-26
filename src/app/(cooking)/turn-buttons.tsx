"use client";

import { Carrot, ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { LeaveLink } from "./leave-link";
import { useHurry } from "./use-hurry";

/** The button on the right, or a link that ends the cooking if there is nothing to press. */
export type Next = {
  icon: LucideIcon;
  label: string;
  /** The id of what somebody should know before pressing. */
  describedBy?: string;
  onPress?: () => void;
  /** Turns the page, which the arrow key does as well. Only that may be done by a tap too many. */
  isTurning?: boolean;
  /** Changes with everything that somebody should have seen before pressing. */
  seen?: string;
  isBusy?: boolean;
};

type TurnButtonsProps = {
  /** Undefined on the first page. */
  onBack?: () => void;
  next: Next;
  onIngredients?: () => void;
};

/**
 * Below the step on an upright screen, with the ingredients between them. On its side, the whole left and right
 * edge turn the page. Large enough for a knuckle or an elbow. Where there is no button, the notch of a phone may be.
 */
export function TurnButtons({ onBack, next, onIngredients }: TurnButtonsProps) {
  const { t } = useI18n();
  const isHurried = useHurry(next.isTurning ? "" : `${next.label} ${next.seen}`);
  return (
    <nav
      aria-label={t.cooking.title}
      className="@container bottom-0 z-1 flex border-t-2 border-rim bg-surface screen-high:sticky landscape:contents"
    >
      {onBack ? (
        <Edge className="landscape:col-start-1 landscape:border-r-2 landscape:pl-[env(safe-area-inset-left)]">
          <TurnButton icon={ChevronLeft} label={t.cooking.back} shortcut="ArrowLeft" onPress={onBack} />
        </Edge>
      ) : (
        <div className="landscape:col-start-1 landscape:w-[env(safe-area-inset-left)]" />
      )}
      {onIngredients && (
        <div className="flex min-w-0 grow basis-0 border-x-2 border-ground landscape:hidden">
          <TurnButton icon={Carrot} label={t.recipe.ingredients} onPress={onIngredients} />
        </div>
      )}
      <Edge className="landscape:col-start-3 landscape:border-l-2 landscape:pr-[env(safe-area-inset-right)]">
        {/* At the end it is another button, so that the focus goes to the top of the page and does not stay on it. */}
        <NextButton key={String(next.isTurning)} next={next} isHurried={isHurried} />
      </Edge>
    </nav>
  );
}

function Edge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <div
      className={`flex min-w-0 grow basis-0 landscape:sticky landscape:top-0 landscape:row-span-2 landscape:row-start-1 landscape:h-dvh landscape:border-ground ${className}`}
    >
      {children}
    </div>
  );
}

type NextButtonProps = {
  next: Next;
  /** Whether a press was meant for the button that was there before. */
  isHurried: (press: { timeStamp: number }) => boolean;
};

function NextButton({ next: { icon, label, describedBy, onPress, isTurning, isBusy }, isHurried }: NextButtonProps) {
  if (onPress && isTurning) return <TurnButton icon={icon} label={label} shortcut="ArrowRight" isPrimary onPress={onPress} />;
  const ignoreHurry = (event: MouseEvent) => {
    if (isHurried(event)) event.preventDefault();
  };
  // A press that is ignored must not take the focus either, which is at the top of the page or on a message.
  if (!onPress) {
    return (
      <LeaveLink className={turnClass(true)} onMouseDown={ignoreHurry} onClick={ignoreHurry}>
        <Face icon={icon} label={label} isWordFirst />
      </LeaveLink>
    );
  }
  return (
    <TurnButton
      icon={icon}
      label={label}
      describedBy={describedBy}
      isPrimary
      isBusy={isBusy}
      isWordFirst
      onMouseDown={ignoreHurry}
      onPress={(event) => !isHurried(event) && onPress()}
    />
  );
}

type FaceProps = {
  icon: LucideIcon;
  label: string;
  /** With large text on a small phone, a word and an icon do not fit. An arrow says enough, but not everything does. */
  isWordFirst?: boolean;
};
type TurnButtonProps = FaceProps & {
  describedBy?: string;
  shortcut?: string;
  isPrimary?: boolean;
  isBusy?: boolean;
  onMouseDown?: (event: MouseEvent) => void;
  onPress: (event: MouseEvent) => void;
};

/** Ignores presses while it is busy. A disabled button would lose the focus. */
function TurnButton({ describedBy, shortcut, isPrimary, isBusy, onMouseDown, onPress, ...face }: TurnButtonProps) {
  return (
    <button
      type="button"
      onMouseDown={onMouseDown}
      onClick={isBusy ? undefined : onPress}
      aria-disabled={isBusy || undefined}
      aria-describedby={describedBy}
      aria-keyshortcuts={shortcut}
      className={turnClass(isPrimary)}
    >
      <Face {...face} />
    </button>
  );
}

const turnClass = (isPrimary = false) =>
  "flex min-h-20 w-full min-w-0 touch-manipulation flex-col items-center justify-center gap-1 px-1 pt-2 pb-safe-2 text-center font-semibold [font-stretch:88%] " +
  "-outline-offset-6 select-none aria-disabled:opacity-60 landscape:w-24 landscape:pb-2 wide:text-lg landscape:wide:w-32 " +
  (isPrimary ? "bg-enamel text-on-enamel outline-on-enamel hover:bg-enamel-strong" : "text-enamel hover:bg-enamel-soft");

const Face = ({ icon: Icon, label, isWordFirst }: FaceProps) => (
  <>
    <Icon className={`size-8 shrink-0 ${isWordFirst ? "@max-[11rem]:hidden" : ""}`} aria-hidden="true" />
    <span className={`max-w-full ${isWordFirst ? "leading-tight" : "@max-[11rem]:sr-only"}`}>{label}</span>
  </>
);
