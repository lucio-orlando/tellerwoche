"use client";

import { useI18n } from "@/i18n/client";
import { buttonClass } from "@/ui/button";

/** For whoever is signed out with something on the page that is not saved yet. It opens a new tab, and the page stays. */
export function LoginBeside() {
  const { t } = useI18n();
  return (
    <a href="/login" target="_blank" rel="noopener" className={buttonClass("secondary")}>
      {t.login.newTab}
    </a>
  );
}
