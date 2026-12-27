"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ComponentProps, createContext, type ReactNode, use, useEffect } from "react";
import { useWayBack } from "@/client/use-way-back";
import { lookAgainAction } from "./actions";

type Leaving = { to: string; goBack: () => boolean };
const LeavingContext = createContext<Leaving>({ to: "/", goBack: () => false });

/** `to` is where the links in it lead, if there is no way back to where somebody came from. */
export function LeavingProvider({ to, children }: { to: string; children: ReactNode }) {
  const goBack = useWayBack();
  useFreshPageBehind();
  return <LeavingContext value={{ to, goBack }}>{children}</LeavingContext>;
}

type LeaveLinkProps = Pick<ComponentProps<typeof Link>, "className" | "children" | "onMouseDown" | "onClick"> & { label?: string };

/** Ends the cooking. It leads back rather than on, see `useWayBack`. */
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
