"use client";

import { useI18n } from "@/i18n/client";
import { Button } from "@/ui/button";

export function DismissForm({ action }: { action: () => Promise<void> }) {
  const { t } = useI18n();
  const dismiss = async () => {
    await action();
    // The button goes away together with the focus it has.
    document.getElementById("content")?.focus();
  };
  return (
    <form action={dismiss} className="grid">
      <Button type="submit" variant="secondary">
        {t.actions.dismiss}
      </Button>
    </form>
  );
}
