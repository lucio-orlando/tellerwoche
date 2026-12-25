"use client";

import { useI18n } from "@/i18n/client";

export default function ErrorPage() {
  const { t } = useI18n();
  return (
    <main className="narrow">
      <h1>{t.error.title}</h1>
      <p>{t.error.text}</p>
      <button type="button" onClick={() => window.location.reload()}>
        {t.error.retry}
      </button>
    </main>
  );
}
