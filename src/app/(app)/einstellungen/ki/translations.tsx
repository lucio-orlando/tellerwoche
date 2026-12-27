import type { ReactNode } from "react";
import { ActionButton } from "@/forms/action-button";
import type { I18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { type Locale, LOCALES } from "@/i18n/locale";
import type { MissingTranslations } from "@/server/recipe-translations";
import type { CatchUp } from "@/server/translation-queue";
import { FormMessage } from "@/ui/form-message";
import { Section } from "@/ui/section";
import { catchUpAction } from "./actions";
import { formatUsd } from "./format-usd";
import { LanguageSwitch } from "./language-switch";
import { Progress } from "./progress";

type TranslationsProps = {
  languages: Locale[];
  missing: MissingTranslations;
  catchUp: CatchUp | null;
  /** What the limit leaves for the rest of the month, and until when. */
  leftMicroUsd: number;
  until: string;
  i18n: I18n;
};

/** Into which languages recipes are translated, and a button for all that are not yet. */
export function Translations({ languages, missing, catchUp, leftMicroUsd, until, i18n }: TranslationsProps) {
  const { t, locale } = i18n;
  const count = missing.recipeIds.length;
  const problem = catchUp?.problem === "month" ? fill(t.ai.translate.month, { date: until }) : catchUp?.problem && t.ai.translate.failed;
  const rest = (): ReactNode => {
    if (catchUp?.isRunning) return <Progress done={catchUp.done} total={catchUp.total} />;
    if (languages.length === 0) return null;
    if (count === 0) return <p className="text-muted">{t.ai.translate.complete}</p>;
    return (
      <>
        {problem && <FormMessage tone="error">{problem}</FormMessage>}
        <p className="text-muted">
          {plural(t.ai.translate.missing, count, locale)} {fill(t.ai.translate.cost, { cost: formatUsd(missing.microUsd, locale) })}
          {missing.microUsd > leftMicroUsd && ` ${t.ai.translate.tooMuch}`}
        </p>
        <ActionButton action={catchUpAction} label={plural(t.ai.translate.start, count, locale)} />
      </>
    );
  };
  return (
    <Section title={t.ai.translate.title} text={t.ai.translate.text}>
      <div className="grid gap-2">
        {LOCALES.map((language) => (
          <LanguageSwitch key={language} language={language} isChosen={languages.includes(language)} />
        ))}
      </div>
      {rest()}
    </Section>
  );
}
