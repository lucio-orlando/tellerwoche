import { addedAmount } from "./added-amount";
import { type LineProps, Remarks } from "./line-summary";

/** A line for whoever reads the recipe. That it counts goes without saying, so only the weight stands beside it. */
export function SettledLine({ line, i18n }: LineProps) {
  const { t } = i18n;
  const added = addedAmount(line, i18n);
  return (
    <span className="flex min-w-0 grow flex-wrap justify-between gap-x-4">
      <span className="min-w-0 grow basis-32">
        <span className="block font-medium">{line.originalLine}</span>
        {line.status !== "ok" && (
          <span className="block text-sm text-muted">{line.status === "ignored" ? t.review.ignored : t.review.noAmountText}</span>
        )}
        <Remarks line={line} i18n={i18n} />
      </span>
      {added && <span className="text-muted tabular-nums">{added}</span>}
    </span>
  );
}
