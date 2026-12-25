"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import { ConfirmDialog } from "@/ui/confirm-dialog";

/** Asks before links, reloading or closing the page take away codes that cannot be shown again. */
export function LeaveGuard() {
  const { t } = useI18n();
  const router = useRouter();
  const [target, setTarget] = useState("");
  const [isAsking, setIsAsking] = useState(false);

  useEffect(() => {
    // The browser asks in its own words.
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href^='/']");
      // With these keys, the link opens elsewhere and this page stays.
      if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      setTarget(link.pathname);
      setIsAsking(true);
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  return (
    <ConfirmDialog
      open={isAsking}
      onOpenChange={setIsAsking}
      title={t.twoFactor.leaveTitle}
      text={t.twoFactor.leaveText}
      confirm={t.twoFactor.leave}
      tone="danger"
      onConfirm={() => router.push(target)}
    />
  );
}
