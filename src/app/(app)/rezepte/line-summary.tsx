import { CircleCheck, CircleDashed } from "lucide-react";
import type { I18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { IngredientView } from "@/server/recipes";
import { isOpen, lineText } from "./line-text";

/** The wording of a line, how it counts, and what else the AI saw in it, such as a second food. */
export function LineSummary({ line, i18n }: { line: IngredientView; i18n: I18n }) {
  const { t } = i18n;
  const Icon = isOpen(line) ? CircleDashed : CircleCheck;
  return (
    <>
      <Icon className={`mt-0.5 size-5 shrink-0 ${isOpen(line) ? "text-muted" : "text-enamel"}`} aria-hidden="true" />
      <span className="min-w-0 grow">
        <span className="block font-medium">{line.originalLine}</span>
        <span className="block text-sm text-muted">
          {line.uncertain && `${t.review.suggestion}: `}
          {lineText(line, i18n)}
        </span>
        {line.includesLiquid && <span className="block text-sm text-muted">{t.review.includesLiquid}</span>}
        {line.note && <span className="block text-sm text-muted">{fill(t.review.note, { note: line.note })}</span>}
      </span>
    </>
  );
}
