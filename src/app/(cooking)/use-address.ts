import { usePathname } from "next/navigation";
import { useEffect, useEffectEvent } from "react";

/**
 * Keeps the query of the address up to date, without entries in the history: going back leaves the page at once
 * instead of walking through all the steps. An open sheet has an entry of its own, which stays as it is.
 */
export function useAddress(query: string, isSheetOpen: boolean) {
  const pathname = usePathname();
  const update = useEffectEvent(() => {
    // On the way to another page, the address is already that one.
    if (isSheetOpen || location.pathname !== pathname || location.search === query) return;
    // What ./leave-link.tsx has noted stays.
    history.replaceState({ isFromInside: history.state?.isFromInside }, "", `${pathname}${query}`);
  });
  useEffect(() => update(), [query, isSheetOpen]);
  useEffect(() => {
    // The entry below a sheet still has the address of when the sheet was opened.
    const onMove = () => update();
    addEventListener("popstate", onMove);
    return () => removeEventListener("popstate", onMove);
  }, []);
}
