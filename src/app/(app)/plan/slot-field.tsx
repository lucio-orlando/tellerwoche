"use client";

import { SLOTS } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { ChoiceTile } from "@/ui/choice-tile";
import type { When } from "./draft";

type SlotFieldProps = { when: When; onChange: (when: When) => void };

/** One of the four meals of a day. On a small phone their names need all the room. */
export function SlotField({ when, onChange }: SlotFieldProps) {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend className="sr-only">{t.plan.slot}</legend>
      <div className="grid grid-cols-2 gap-1.5 @min-[19rem]:grid-cols-[repeat(4,auto)] @min-[22rem]:justify-start">
        {SLOTS.map((slot) => {
          const [name, short] = [t.slots[slot], t.plan.slotsShort[slot]];
          return (
            <ChoiceTile key={slot} name="slot" isChecked={slot === when.slot} onChoose={() => onChange({ ...when, slot })}>
              {short !== name && <span className="sr-only">{name}</span>}
              <span aria-hidden={short !== name || undefined} className="text-sm font-semibold hyphens-auto [hyphenate-limit-chars:5_2_2] @min-[22rem]:px-1.5">
                {short}
              </span>
            </ChoiceTile>
          );
        })}
      </div>
    </fieldset>
  );
}
