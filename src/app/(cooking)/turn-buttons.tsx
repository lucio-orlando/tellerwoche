"use client";

import { ArrowLeft, ArrowRight, Carrot, ChevronLeft, type LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { LeaveLink } from "./leave-link";
import { useHurry } from "./use-hurry";

/** The button on the right, or a link that ends the cooking if there is nothing to press. */
export type Next = {
  icon?: LucideIcon;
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
 * Below the step, with the ingredients between them unless those are on the page. On a phone on its side, the whole left
 * and right edge turn the page. Large enough for a knuckle or an elbow: each takes all the room up to the next one, and what is
 * seen of it is smaller. Where there is no button, the notch of a phone may be.
 */
export function TurnButtons({ onBack, next, onIngredients }: TurnButtonsProps) {
  const { t } = useI18n();
  const isHurried = useHurry(next.isTurning ? "" : `${next.label} ${next.seen}`);
  return (
    <nav aria-label={t.cooking.title} className="@container bottom-0 z-1 flex bg-ground px-[8px] screen-high:sticky side:contents desk:items-center desk:px-[calc(var(--desk-edge)-4px)] desk:pb-[calc(var(--desk-edge)-20px)]">
      {onBack ? (
        <Edge className="shrink-0 side:col-start-1 side:w-[calc(min(5.5rem,13vw)+env(safe-area-inset-left))] side:pl-[env(safe-area-inset-left)]">
          <TurnButton icon={ChevronLeft} label={t.cooking.back} shortcut="ArrowLeft" look="small" onPress={onBack} />
        </Edge>
      ) : (
        <div className="side:col-start-1 side:w-[env(safe-area-inset-left)]" />
      )}
      {onIngredients && (
        <div className="flex min-w-0 shrink-0 side:hidden desk:hidden">
          <TurnButton icon={Carrot} label={t.recipe.ingredients} look="word" onPress={onIngredients} />
        </div>
      )}
      <Edge className="min-w-0 grow basis-0 desk:grow-0 desk:basis-[clamp(15rem,20vw,22rem)] side:col-start-3 side:w-[calc(min(9rem,19vw)+env(safe-area-inset-right))] side:pr-[env(safe-area-inset-right)]">
        {/* At the end it is another button, so that the focus goes to the top of the page and does not stay on it. */}
        <NextButton key={String(next.isTurning)} next={next} isHurried={isHurried} />
      </Edge>
      {next.isTurning && <Keys />}
    </nav>
  );
}

/** For whoever has more than a touch screen, and so a keyboard. The buttons tell screen readers of their keys themselves. */
function Keys() {
  const { t } = useI18n();
  return (
    <p className="mb-3 ml-4 hidden items-center gap-1.5 font-semibold text-muted desk:not-pointer-coarse:flex" aria-hidden="true">
      <span className="mr-1">{t.cooking.orKeys}</span>
      {[ArrowLeft, ArrowRight].map((Icon, i) => (
        <kbd key={i} className="grid size-8 place-items-center rounded-tag bg-quiet">
          <Icon className="size-4.5" strokeWidth={2.5} />
        </kbd>
      ))}
    </p>
  );
}

function Edge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <div className={`flex side:sticky side:top-0 side:row-span-2 side:row-start-1 side:h-dvh ${className}`}>{children}</div>
  );
}

type NextButtonProps = {
  next: Next;
  /** Whether a press was meant for the button that was there before. */
  isHurried: (press: { timeStamp: number }) => boolean;
};

function NextButton({ next: { icon, label, describedBy, onPress, isTurning, isBusy }, isHurried }: NextButtonProps) {
  if (onPress && isTurning) return <TurnButton icon={icon} label={label} shortcut="ArrowRight" onPress={onPress} />;
  const ignoreHurry = (event: MouseEvent) => {
    if (isHurried(event)) event.preventDefault();
  };
  // A press that is ignored must not take the focus either, which is at the top of the page or on a message.
  if (!onPress) {
    return (
      <LeaveLink className={TARGET} onMouseDown={ignoreHurry} onClick={ignoreHurry}>
        <Face icon={icon} label={label} />
      </LeaveLink>
    );
  }
  return (
    <TurnButton
      icon={icon}
      label={label}
      describedBy={describedBy}
      isBusy={isBusy}
      onMouseDown={ignoreHurry}
      onPress={(event) => !isHurried(event) && onPress()}
    />
  );
}

type FaceProps = {
  icon?: LucideIcon;
  label: string;
  /** `main` leads on, and is the one to find. */
  look?: keyof typeof LOOKS;
};
type TurnButtonProps = FaceProps & {
  describedBy?: string;
  shortcut?: string;
  isBusy?: boolean;
  onMouseDown?: (event: MouseEvent) => void;
  onPress: (event: MouseEvent) => void;
};

/** Ignores presses while it is busy. A disabled button would lose the focus. */
function TurnButton({ describedBy, shortcut, isBusy, onMouseDown, onPress, ...face }: TurnButtonProps) {
  return (
    <button
      type="button"
      onMouseDown={onMouseDown}
      onClick={isBusy ? undefined : onPress}
      aria-disabled={isBusy || undefined}
      aria-describedby={describedBy}
      aria-keyshortcuts={shortcut}
      className={TARGET}
    >
      <Face {...face} />
    </button>
  );
}

/** What can be pressed, with nothing between two of them that does not answer. The room around it does not grow with the text. */
const TARGET = "group flex w-full min-w-0 touch-manipulation px-[4px] pt-[8px] pb-[max(20px,env(safe-area-inset-bottom))] outline-none select-none side:py-2";

/** What is seen of it. Its sizes depend on the screen as well, or large text would leave no room for what is written. */
const PILL =
  "flex min-h-[max(60px,min(4.75rem,19.5cqi))] w-full min-w-[min(4.75rem,19.5cqi)] items-center justify-center rounded-full border-[2.5px] border-transparent text-center " +
  "outline-offset-2 outline-ink group-focus-visible:outline-3 side:min-w-0 side:flex-col";

const LOOKS = {
  /** While it is busy, it is an outline. Its letters never get paler. */
  main:
    "gap-x-2 gap-y-1 bg-(--main,var(--ink)) px-3 py-[min(0.5rem,2cqi)] text-[1.4375rem] leading-[1.1] @max-[21rem]:px-[min(0.5rem,3cqi)] @max-[21rem]:text-[min(1.25rem,8cqi)] side:px-1.5 side:text-[min(1.4375rem,3.2vw)] " +
    "font-bold text-(--on-main,var(--ground)) group-not-aria-disabled:group-hover:ring-2 group-hover:ring-(--main,var(--ink)) " +
    "group-aria-disabled:border-dashed group-aria-disabled:border-ink group-aria-disabled:bg-ground group-aria-disabled:text-ink",
  /** On a phone, the word stands below the icon, so that what leads on gets the room. */
  word: "gap-2 bg-quiet px-5 font-bold group-hover:bg-line @max-[30rem]:flex-col @max-[30rem]:gap-0.5 @max-[30rem]:px-2.5 @max-[30rem]:text-sm @max-[30rem]:leading-tight @max-[18rem]:px-0",
  small: "bg-quiet font-bold group-hover:bg-line",
};

/** With large text or on a very small phone, only what leads on has room for a word, and that one for nothing else. */
const WORDS = { main: "min-w-0 hyphens-auto", word: "@max-[18rem]:sr-only", small: "sr-only" };

function Face({ icon: Icon, label, look = "main" }: FaceProps) {
  return (
    <span className={`${PILL} ${LOOKS[look]}`}>
      {look !== "main" && Icon && <Icon className="size-[min(1.5rem,9vw)] shrink-0 side:size-8" aria-hidden="true" />}
      <span className={WORDS[look]}>{label}</span>
      {look === "main" && Icon && <Icon className="size-6 shrink-0 @max-[18rem]:not-side:hidden" strokeWidth={2.75} aria-hidden="true" />}
    </span>
  );
}
