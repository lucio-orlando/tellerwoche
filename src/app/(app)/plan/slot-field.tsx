"use client";

import { SLOTS } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { ChoiceTile } from "@/ui/choice-tile";
import type { When } from "./draft";

type SlotFieldProps = { when: When; onChange: (when: When) => void };

/** One of the four meals of a day. */
export function SlotField({ when, onChange }: SlotFieldProps) {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend className="sr-only">{t.plan.slot}</legend>
      <div className="grid grid-cols-2 gap-1.5 @min-[22rem]:grid-cols-[repeat(4,auto)]">
        {SLOTS.map((slot) => (
          <ChoiceTile key={slot} name="slot" isChecked={slot === when.slot} onChoose={() => onChange({ ...when, slot })}>
            <span className="text-sm font-semibold hyphens-auto">{t.slots[slot]}</span>
          </ChoiceTile>
        ))}
      </div>
    </fieldset>
  );
}
