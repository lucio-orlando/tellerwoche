"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { Button } from "./button";
import { FormMessage } from "./form-message";

export function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [result, setResult] = useState<"copied" | "failed">();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      setResult("failed");
    }
  };
  const Icon = result === "copied" ? Check : Copy;
  return (
    <>
      <Button variant="secondary" onClick={copy}>
        <Icon className="size-5 shrink-0" aria-hidden="true" />
        {result === "copied" ? t.actions.copied : t.actions.copy}
      </Button>
      <span role="status" className="sr-only">
        {result === "copied" && t.actions.copied}
      </span>
      {result === "failed" && <FormMessage tone="error">{t.actions.copyFailed}</FormMessage>}
    </>
  );
}
