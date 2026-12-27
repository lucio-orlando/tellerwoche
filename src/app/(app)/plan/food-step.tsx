"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { SheetBody, SheetHeader } from "@/ui/sheet";
import { FoodField } from "../rezepte/[id]/pruefen/food-field";
import { OwnFoodDialog } from "../rezepte/[id]/pruefen/own-food-dialog";
import type { FoodOption } from "../rezepte/food-option";
import { TextButton } from "./plan-fields";

type FoodStepProps = { title: string; date: string; today: string; onChoose: (food: FoodOption) => void; onBack: () => void };

/** A single food, such as a banana. */
export function FoodStep({ title, date, today, onChoose, onBack }: FoodStepProps) {
  const { t } = useI18n();
  const [ownFood, setOwnFood] = useState<string>();
  const field = useRef<HTMLDivElement>(null);
  // Somebody who comes here wants to type, and there is nothing else to do.
  useEffect(() => field.current?.querySelector("input")?.focus(), []);
  return (
    <>
      <SheetHeader title={title} day={{ date, today }}>
        <TextButton onClick={onBack}>{t.actions.back}</TextButton>
      </SheetHeader>
      <SheetBody>
        {/* Room for the list below the field. */}
        <div ref={field} className="min-h-104">
          <FoodField label={t.plan.food} initialQuery="" food={null} onChange={(food) => food && onChoose(food)} onOwnFood={setOwnFood} />
        </div>
      </SheetBody>
      <OwnFoodDialog name={ownFood} onClose={() => setOwnFood(undefined)} onCreated={onChoose} />
    </>
  );
}
