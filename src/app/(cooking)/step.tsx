"use client";

import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import type { Dish } from "./load-dish";

/**
 * As large as the room allows, as it is read from the other side of the kitchen. Short steps get larger letters
 * than long ones. The least grows with the letters that somebody has set.
 */
const SIZES = [
  { upTo: 60, className: "text-[clamp(1.875rem,min(11cqi,14dvh),5.5rem)] leading-[1.15]" },
  { upTo: 120, className: "text-[clamp(1.75rem,min(9.5cqi,11.5dvh),4.5rem)] leading-[1.2]" },
  { upTo: 260, className: "text-[clamp(1.625rem,min(7.5cqi,8.5dvh),3.75rem)] leading-[1.25]" },
  { upTo: Infinity, className: "text-[clamp(1.375rem,min(5.75cqi,6.75dvh),2.75rem)] leading-[1.35]" },
];

type StepProps = { step: Dish["steps"][number]; isScaled: boolean; recipeServings: number | null };

export function Step({ step: { text, hasAmounts }, isScaled, recipeServings }: StepProps) {
  const { t, locale } = useI18n();
  const { className } = SIZES.find(({ upTo }) => text.length <= upTo)!;
  return (
    <div className="grid animate-fade gap-5">
      <p lang="de" className={`font-medium hyphens-auto @min-[14rem]:[hyphenate-limit-chars:10_4_4] ${className}`}>
        {text}
      </p>
      {hasAmounts && isScaled && recipeServings !== null && (
        <p className="justify-self-start rounded-control bg-ground px-3.5 py-2.5 font-medium">{plural(t.cooking.amountsInText, recipeServings, locale)}</p>
      )}
    </div>
  );
}
