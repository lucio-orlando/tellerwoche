import { useI18n } from "@/i18n/client";
import type { DishStep } from "./load-dish";

/** All steps beside the ingredients, for whoever wants to know what is coming before the stove is on. */
export function Preview({ steps }: { steps: DishStep[] }) {
  const { t } = useI18n();
  return (
    <>
      <p className="text-lg font-extrabold tracking-[-0.02em]">{t.cooking.preview}</p>
      <ol className="mt-4 grid gap-4">
        {steps.map(({ text, lang }, i) => (
          <li key={i} className="flex items-baseline gap-3">
            <span className="w-6 shrink-0 text-row font-bold tabular-nums">{i + 1}</span>
            <span lang={lang} className="min-w-0">{text}</span>
          </li>
        ))}
      </ol>
    </>
  );
}
