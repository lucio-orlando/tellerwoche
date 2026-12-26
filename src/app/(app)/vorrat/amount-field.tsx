import type { Ref } from "react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { PantryFood } from "@/server/pantry";
import { Stepper } from "@/ui/stepper";
import { TextField } from "@/ui/text-field";
import { amountText, readGrams, stepAmount, writeGrams } from "./pantry-data";

type AmountFieldProps = {
  food: PantryFood;
  typed: string;
  problem: "wrong" | "tooMuch" | null;
  field: Ref<HTMLInputElement>;
  onType: (typed: string) => void;
};

/** How much is there, in grams. The buttons go by whole pieces if the food has any. */
export function AmountField({ food, typed, problem, field, onType }: AmountFieldProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const read = readGrams(typed);
  const grams = Number.isNaN(read) ? 0 : read;
  const step = (direction: 1 | -1) => () => onType(writeGrams(stepAmount(grams, direction, food.gramsPerPiece), locale));
  // What the number means, wherever that is more than the number.
  const meaning = amountText(grams, food, i18n);
  const isTelling = !problem && grams > 0 && meaning !== `${typed.trim()} g`;
  return (
    <div className="flex flex-wrap items-start gap-3 @min-[18rem]:flex-nowrap">
      <div className="min-w-0 grow basis-40">
        <TextField
          ref={field}
          label={t.stock.amount}
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={12}
          value={typed}
          onChange={(event) => onType(event.target.value)}
          onFocus={(event) => event.target.select()}
          hint={isTelling ? meaning : undefined}
          error={problem ? { wrong: t.stock.amountWrong, tooMuch: t.stock.amountTooMuch }[problem] : undefined}
        />
      </div>
      <div className="@min-[18rem]:mt-7.5">
        <Stepper
          less={fill(t.stock.less, { food: food.name })}
          more={fill(t.stock.more, { food: food.name })}
          onLess={grams > 0 ? step(-1) : undefined}
          onMore={step(1)}
        />
      </div>
    </div>
  );
}
