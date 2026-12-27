"use client";

import { ActionForm } from "@/forms/action-form";
import { NameField } from "@/forms/fields";
import { useI18n } from "@/i18n/client";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/i18n/locale";
import { ChoiceField } from "@/ui/choice-field";
import { saveProfileAction } from "./actions";

export function ProfileForm({ name, locale }: { name: string; locale: Locale | null }) {
  const { t } = useI18n();
  const languages = LOCALES.map((one) => ({ value: one, label: LOCALE_NAMES[one], lang: one }));
  return (
    <ActionForm action={saveProfileAction} initial={{ name, locale: locale ?? "browser" }} submit={t.actions.save} isPage>
      {(field) => (
        <>
          <NameField hint={t.profile.nameHint} {...field("name")} />
          <ChoiceField
            label={t.language}
            options={[{ value: "browser", label: t.profile.followBrowser }, ...languages]}
            {...field("locale")}
          />
        </>
      )}
    </ActionForm>
  );
}
