import { STOCK_STATES, type StockState } from "@/domain/stock";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";

type StateButtonsProps = {
  food: string;
  state: StockState | null;
  /** Then the state is only what somebody said long ago, or may be another one by now, and a press on it confirms it. */
  isDoubtful: boolean;
  onPress: (state: StockState) => void;
};

/** For a food of which only matters whether it is there. A press counts at once. */
export function StateButtons({ food, state, isDoubtful, onPress }: StateButtonsProps) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={fill(t.stock.howMuch, { food })} className="flex flex-wrap rounded-[1.5rem] bg-quiet">
      {STOCK_STATES.map((one) => (
        <button
          key={one}
          type="button"
          aria-pressed={one === state}
          data-doubtful={isDoubtful || undefined}
          onClick={() => (one !== state || isDoubtful) && onPress(one)}
          className="min-h-11 min-w-13 grow rounded-[1.5rem] border-2 border-transparent px-1.5 text-sm font-semibold whitespace-nowrap text-muted hover:text-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-ground data-doubtful:aria-pressed:border-dashed data-doubtful:aria-pressed:bg-ground data-doubtful:aria-pressed:text-ink forced-colors:not-data-doubtful:aria-pressed:bg-[Highlight] forced-colors:not-data-doubtful:aria-pressed:text-[HighlightText] forced-colors:not-data-doubtful:aria-pressed:forced-color-adjust-none"
        >
          {t.stock.states[one]}
        </button>
      ))}
    </div>
  );
}
