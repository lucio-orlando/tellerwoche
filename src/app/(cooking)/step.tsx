"use client";

import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { Hint } from "./hint";
import type { Dish } from "./load-dish";

/**
 * As large as the room allows, as it is read from the other side of the kitchen. Short steps get larger letters
 * than long ones. The least grows with the letters that somebody has set. On a desk, what is around the step needs room too.
 */
const SIZES = [
  { upTo: 60, className: "text-[clamp(1.875rem,min(11cqi,14dvh),5.5rem)] leading-[1.1] desk:text-[clamp(2rem,min(10cqi,11dvh),8rem)] desk:leading-[1.04]" },
  { upTo: 120, className: "text-[clamp(1.75rem,min(9.75cqi,11.5dvh),4.5rem)] leading-[1.14] desk:text-[clamp(1.875rem,min(7.75cqi,8.75dvh),6.5rem)] desk:leading-[1.06]" },
  { upTo: 260, className: "text-[clamp(1.625rem,min(7.5cqi,8.5dvh),3.75rem)] leading-[1.18] desk:text-[clamp(1.75rem,min(5.5cqi,6dvh),4.5rem)] desk:leading-[1.14]" },
  { upTo: Infinity, className: "text-[clamp(1.375rem,min(5.75cqi,6.75dvh),2.75rem)] leading-[1.25] desk:text-[clamp(1.375rem,min(4cqi,4.25dvh),3rem)] desk:leading-[1.22]" },
];

type StepProps = { step: Dish["steps"][number]; isScaled: boolean; recipeServings: number | null };

export function Step({ step: { text, hasAmounts }, isScaled, recipeServings }: StepProps) {
  const { t, locale } = useI18n();
  const { className } = SIZES.find(({ upTo }) => text.length <= upTo)!;
  return (
    <div className="grid animate-fade grid-cols-[minmax(0,1fr)] gap-3">
      {hasAmounts && isScaled && recipeServings !== null && <Hint>{plural(t.cooking.amountsInText, recipeServings, locale)}</Hint>}
      <p lang="de" className={`font-bold tracking-[-0.012em] hyphens-auto @min-[14rem]:[hyphenate-limit-chars:10_4_4] ${className}`}>
        {text}
      </p>
    </div>
  );
}

type NeighbourProps = {
  label: string;
  text: string;
  /** The steps are as the recipe has them, and the end is not one of them. */
  isStep: boolean;
  className: string;
};

/** The step before or after this one, in small, so that nobody has to turn the page to get ready for it. */
export function Neighbour({ label, text, isStep, className }: NeighbourProps) {
  return (
    <p className={`text-[clamp(1.0625rem,2.8cqi,1.75rem)] leading-[1.35] text-muted desk:max-w-[56ch] desk:text-[clamp(1.0625rem,min(2.3cqi,2.8dvh),1.75rem)] ${className}`}>
      <span className="block text-base font-bold">{label}</span>
      <span lang={isStep ? "de" : undefined} className="line-clamp-3 desk:line-clamp-2">{text}</span>
    </p>
  );
}
