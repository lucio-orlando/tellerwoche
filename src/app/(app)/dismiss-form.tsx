"use client";

import { Button } from "@/ui/button";

export function DismissForm({ action, label }: { action: () => Promise<void>; label: string }) {
  const dismiss = async () => {
    await action();
    // The button goes away together with the focus it has.
    document.getElementById("content")?.focus();
  };
  return (
    <form action={dismiss} className="grid">
      <Button type="submit" variant="secondary">
        {label}
      </Button>
    </form>
  );
}
