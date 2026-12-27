import { STOCK_STATES, type StockState } from "@/domain/stock";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { Segments } from "@/ui/segments";

type StateButtonsProps = {
  food: string;
  state: StockState | null;
  /** Then the state is only what somebody said long ago, or may be another one by now, and a press on it confirms it. */
  isDoubtful: boolean;
  onPress: (state: StockState) => void;
  size?: "small";
};

/** For a food of which only matters whether it is there. A press counts at once. */
export function StateButtons({ food, state, isDoubtful, onPress, size }: StateButtonsProps) {
  const { t } = useI18n();
  return (
    <Segments
      label={fill(t.stock.howMuch, { food })}
      options={STOCK_STATES.map((value) => ({ value, label: t.stock.states[value] }))}
      value={state}
      isDoubtful={isDoubtful}
      onChange={(one) => (one !== state || isDoubtful) && onPress(one)}
      size={size}
    />
  );
}
