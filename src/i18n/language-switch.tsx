"use client";

import { setLocaleAction } from "./actions";
import { useI18n } from "./client";
import { LOCALE_NAMES, LOCALES } from "./locale";

export function LanguageSwitch() {
  const { t, locale: current } = useI18n();
  return (
    <form action={setLocaleAction}>
      <fieldset className="flex flex-wrap justify-center gap-1">
        <legend className="sr-only">{t.language}</legend>
        {LOCALES.map((locale) => (
          <button
            key={locale}
            type="submit"
            name="locale"
            value={locale}
            lang={locale}
            aria-current={locale === current || undefined}
            className="min-h-11 rounded-field px-3 text-muted underline-offset-6 hover:underline aria-current:font-semibold aria-current:text-ink aria-current:underline aria-current:decoration-ink aria-current:decoration-3"
          >
            {LOCALE_NAMES[locale]}
          </button>
        ))}
      </fieldset>
    </form>
  );
}
