"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ComponentProps, createContext, type ReactNode, use, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { lookAgainAction } from "./actions";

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

type LeaveLinkProps = Pick<ComponentProps<typeof Link>, "className" | "children" | "onMouseDown" | "onClick"> & { label?: string };

/**
 * Ends the cooking. It goes back rather than on, so that the next press of the back button does not lead to the
 * same page once more.
 */
export function LeaveLink({ label, ...link }: LeaveLinkProps) {
  const { to, goBack } = use(LeavingContext);
  return (
    <Link {...link} href={to} replace aria-label={label} onNavigate={(event) => goBack() && event.preventDefault()} />
  );
}

/**
 * Going back shows a page as it was before the cooking, which can be an hour ago. So the next page is loaded again
 * as soon as this one is gone, whichever way somebody leaves: a listener for "popstate" would be gone too early.
 */
function useFreshPageBehind() {
  const pathname = usePathname();
  useEffect(
    () => () => {
      // Without an answer, the page stays as it is. `router.refresh()` would put an error of the browser there.
      if (location.pathname !== pathname) void lookAgainAction().catch(() => {});
    },
    [pathname],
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
  }, [isOpenedInside]);
  // Every time, as the router drops the note when an action has loaded the page again.
  useEffect(() => {
    if (history.state?.isFromInside === isFromInside.current) return;
    history.replaceState({ ...history.state, isFromInside: isFromInside.current }, "");
  });
  return () => isFromInside.current;
}
