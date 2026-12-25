"use client";

import { t } from "@/messages/de-CH";

export default function ErrorPage() {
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
