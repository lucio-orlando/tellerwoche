"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, type ReactNode, use, useEffect, useRef, useState, useSyncExternalStore } from "react";

type Leaving = { to: string; goBack: () => boolean };
const LeavingContext = createContext<Leaving>({ to: "/", goBack: () => false });

/** `to` is where the links in it lead, if there is no way back to where somebody came from. */
export function LeavingProvider({ to, children }: { to: string; children: ReactNode }) {
  const router = useRouter();
  const isFromInside = useFromInside();
  const isLeaving = useRef(false);
  useFreshPageBehind();
  const goBack = () => {
    if (!isFromInside()) return false;
    // A second tap would go back once more.
    if (!isLeaving.current) router.back();
    isLeaving.current = true;
    return true;
  };
  return <LeavingContext value={{ to, goBack }}>{children}</LeavingContext>;
}

type LeaveLinkProps = { label?: string; className: string; children: ReactNode };

/**
 * Ends the cooking. It goes back rather than on, so that the next press of the back button does not lead to the
 * same page once more.
 */
export function LeaveLink({ label, className, children }: LeaveLinkProps) {
  const { to, goBack } = use(LeavingContext);
  return (
    <Link href={to} replace aria-label={label} className={className} onNavigate={(event) => goBack() && event.preventDefault()}>
      {children}
    </Link>
  );
}

/**
 * Going back shows a page as it was before the cooking, which can be an hour ago. So the next page is loaded again
 * as soon as this one is gone, whichever way somebody leaves: a listener for "popstate" would be gone too early.
 */
function useFreshPageBehind() {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(
    () => () => {
      // Without a connection, the browser would show an error instead of the page.
      if (location.pathname !== pathname && navigator.onLine) router.refresh();
    },
    [router, pathname],
  );
}

const never = () => () => {};

/**
 * Whether the entry before this one in the history is a page of the app. The entry itself keeps the answer, for
 * when the page is loaded again.
 */
function useFromInside(): () => boolean {
  // Only a page that the browser has loaded itself starts with what the server drew.
  const isLoaded = useSyncExternalStore(never, () => false, () => true);
  const [isOpenedInside] = useState(!isLoaded);
  const isFromInside = useRef(false);
  useEffect(() => {
    isFromInside.current = history.state?.isFromInside ?? isOpenedInside;
    history.replaceState({ ...history.state, isFromInside: isFromInside.current }, "");
  }, [isOpenedInside]);
  return () => isFromInside.current;
}
