"use client";

import { Share2 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { APP_NAME } from "@/app-name";
import { useI18n } from "@/i18n/client";
import { Button } from "./button";

const never = () => () => {};

/** Opens the phone's own way to send a link. Appears only where the browser has one. */
export function ShareButton({ url }: { url: string }) {
  const { t } = useI18n();
  const canShare = useSyncExternalStore(
    never,
    () => "share" in navigator,
    () => false,
  );
  if (!canShare) return null;
  return (
    // It also fails when the person changes their mind, which needs no message.
    <Button onClick={() => navigator.share({ title: APP_NAME, url }).catch(() => {})}>
      <Share2 className="size-5 shrink-0" aria-hidden="true" />
      {t.actions.share}
    </Button>
  );
}
