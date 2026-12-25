"use client";

import { useI18n } from "@/i18n/client";
import { Button } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";

export default function ErrorPage() {
  const { t } = useI18n();
  return (
    <main className="grid min-h-dvh place-content-center">
      <EmptyState heading="h1" title={t.error.title} text={t.error.text}>
        <Button onClick={() => window.location.reload()}>{t.error.retry}</Button>
      </EmptyState>
    </main>
  );
}
