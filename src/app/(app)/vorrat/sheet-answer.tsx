import { useEffect, useRef } from "react";
import { useI18n } from "@/i18n/client";
import type { ErrorCode } from "@/messages";
import { buttonClass } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { needsLogin } from "./stock-store";

/** What went wrong, or else what is true after an undo, whose button is gone. It takes the focus. */
export function SheetAnswer({ error, text }: { error?: ErrorCode; text: string }) {
  const { t } = useI18n();
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => message.current?.querySelector<HTMLElement>("[role]")?.focus(), []);
  return (
    <div ref={message} className="grid gap-3">
      <FormMessage tone={error ? "error" : "success"}>{text}</FormMessage>
      {needsLogin(error) && (
        <a href="/login" target="_blank" rel="noopener" className={buttonClass("secondary")}>
          {t.login.newTab}
        </a>
      )}
    </div>
  );
}
