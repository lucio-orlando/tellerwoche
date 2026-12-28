import { CircleCheck, CircleDashed } from "lucide-react";
import type { I18n } from "@/i18n/client";
import { colon, fill } from "@/i18n/format";
import type { IngredientView } from "@/server/recipes";
import { isOpen, lineText } from "./line-text";

export type LineProps = { line: IngredientView; i18n: I18n };

/** The wording of a line, how it counts, and what else the AI saw in it, such as a second food. */
export function LineSummary({ line, i18n }: LineProps) {
  const { t } = i18n;
  const Icon = isOpen(line) ? CircleDashed : CircleCheck;
  return (
    <>
      <Icon className={`mt-0.5 size-5 shrink-0 ${isOpen(line) ? "text-muted" : "text-ink"}`} aria-hidden="true" />
      <span className="min-w-0 grow">
        <span className="block font-medium">{line.originalLine}</span>
        <span className="block text-sm text-muted">
          {line.uncertain && `${t.review.suggestion}${colon(i18n.locale)}`}
          {lineText(line, i18n)}
        </span>
        <Remarks line={line} i18n={i18n} />
      </span>
    </>
  );
}

/** What the app or the AI adds to a line. */
export function Remarks({ line: { includesLiquid, note }, i18n: { t } }: LineProps) {
  return (
    <>
      {includesLiquid && <span className="block text-sm text-muted">{t.review.includesLiquid}</span>}
      {note && <span className="block text-sm text-muted">{fill(t.review.note, { note })}</span>}
    </>
  );
}
