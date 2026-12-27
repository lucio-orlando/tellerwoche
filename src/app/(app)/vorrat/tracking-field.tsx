import { useState } from "react";
import { type Tracking, TRACKINGS } from "@/domain/food";
import { isGone } from "@/domain/stock";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { PantryFood } from "@/server/pantry";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { Segments } from "@/ui/segments";
import { amountText } from "./pantry-data";

type TrackingFieldProps = { food: PantryFood; chosen: Tracking; onChoose: (tracking: Tracking) => void };

/** How the food is counted. A press counts at once, but asks first if an amount would be lost. */
export function TrackingField({ food, chosen, onChoose }: TrackingFieldProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [isAsking, setIsAsking] = useState(false);
  const press = (tracking: Tracking) => {
    if (tracking === chosen) return;
    if (tracking === "simple" && !isGone(food)) setIsAsking(true);
    else onChoose(tracking);
  };
  return (
    <div className="grid gap-2">
      <p className="font-semibold">{t.stock.tracking}</p>
      <Segments
        label={t.stock.tracking}
        options={TRACKINGS.map((value) => ({ value, label: t.stock.trackings[value] }))}
        value={chosen}
        onChange={press}
      />
      <p className="text-sm text-muted">{t.stock.trackingHints[chosen]}</p>
      <ConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={t.stock.switchTitle}
        text={fill(t.stock.switchText, { amount: amountText(food.grams, food, i18n) })}
        confirm={t.stock.switchTracking}
        tone="primary"
        onConfirm={() => onChoose("simple")}
      />
    </div>
  );
}
