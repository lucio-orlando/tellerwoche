"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, type ReactNode, use, useEffect, useState, useSyncExternalStore } from "react";

const KEY = "cooking-from-inside";
const LeavingContext = createContext<{ to: string; isFromInside: () => boolean }>({ to: "/", isFromInside: () => false });

/** `to` is where the links in it lead, if there is no way back to where somebody came from. */
export function LeavingProvider({ to, children }: { to: string; children: ReactNode }) {
  const isFromInside = useFromInside();
  return <LeavingContext value={{ to, isFromInside }}>{children}</LeavingContext>;
}

type LeaveLinkProps = { label?: string; className: string; children: ReactNode };

/**
 * Ends the cooking. It goes back rather than on, so that the next press of the back button does not lead to the
 * same page once more.
 */
export function LeaveLink({ label, className, children }: LeaveLinkProps) {
  const router = useRouter();
  const { to, isFromInside } = use(LeavingContext);
  return (
    <Link
      href={to}
      replace
      aria-label={label}
      className={className}
      onNavigate={(event) => {
        if (!isFromInside()) return;
        event.preventDefault();
        router.back();
      }}
    >
      {children}
    </Link>
  );
}

const never = () => () => {};

/** Whether the entry before this one in the history is a page of the app, also after this one was loaded again. */
function useFromInside(): () => boolean {
  const pathname = usePathname();
  // Only a page that the browser has loaded itself starts with what the server drew.
  const isLoaded = useSyncExternalStore(never, () => false, () => true);
  const [isOpenedInside] = useState(!isLoaded);
  useEffect(() => {
    if (isOpenedInside) sessionStorage.setItem(KEY, pathname);
    return () => sessionStorage.removeItem(KEY);
  }, [isOpenedInside, pathname]);
  return () => isOpenedInside || sessionStorage.getItem(KEY) === pathname;
}
