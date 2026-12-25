"use client";

import { ActionForm } from "@/forms/action-form";
import { useI18n } from "@/i18n/client";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/i18n/locale";
import { ChoiceField } from "@/ui/choice-field";
import { saveLanguageAction } from "./actions";

export function LanguageForm({ stored }: { stored: Locale | null }) {
  const { t } = useI18n();
  const languages = LOCALES.map((locale) => ({ value: locale, label: LOCALE_NAMES[locale], lang: locale }));
  return (
    <ActionForm action={saveLanguageAction} initial={{ locale: stored ?? "browser" }} submit={t.actions.save}>
      {(field) => (
        <ChoiceField
          label={t.language}
          options={[{ value: "browser", label: t.profile.followBrowser }, ...languages]}
          {...field("locale")}
        />
      )}
    </ActionForm>
  );
}
