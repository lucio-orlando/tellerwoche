"use client";

import { Carrot, ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/i18n/client";

type TurnButtonsProps = {
  /** Undefined where it goes no further. */
  onBack?: () => void;
  onNext?: () => void;
  /** What comes next, if it is not simply another step. */
  next?: string;
  onIngredients?: () => void;
};

/**
 * Below the step on an upright screen, with the ingredients between them. On its side, the whole left and right
 * edge turn the page. Large enough for a knuckle or an elbow. Where there is no button, the notch of a phone may be.
 */
export function TurnButtons({ onBack, onNext, next, onIngredients }: TurnButtonsProps) {
  const { t } = useI18n();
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
      {onNext ? (
        <Edge className="landscape:col-start-3 landscape:border-l-2 landscape:pr-[env(safe-area-inset-right)]">
          <TurnButton icon={ChevronRight} label={next ?? t.cooking.next} shortcut="ArrowRight" isPrimary onPress={onNext} />
        </Edge>
      ) : (
        <div className="landscape:col-start-3 landscape:w-[env(safe-area-inset-right)]" />
      )}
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

type TurnButtonProps = { icon: LucideIcon; label: string; shortcut?: string; isPrimary?: boolean; onPress: () => void };

function TurnButton({ icon: Icon, label, shortcut, isPrimary, onPress }: TurnButtonProps) {
  return (
    <button
      type="button"
      onClick={onPress}
      aria-keyshortcuts={shortcut}
      className={`flex min-h-20 w-full min-w-0 touch-manipulation flex-col items-center justify-center gap-1 px-1 pt-2 pb-safe-2 font-semibold [font-stretch:88%] -outline-offset-6 select-none landscape:w-24 landscape:pb-2 wide:text-lg landscape:wide:w-32 ${isPrimary ? "bg-enamel text-on-enamel outline-on-enamel hover:bg-enamel-strong" : "text-enamel hover:bg-enamel-soft"}`}
    >
      <Icon className="size-8 shrink-0" aria-hidden="true" />
      {/* With large text on a small phone, no word fits. */}
      <span className="max-w-full @max-[11rem]:sr-only">{label}</span>
    </button>
  );
}
