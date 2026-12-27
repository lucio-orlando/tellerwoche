import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Goes back to the page before this one if that belongs to the app, and says whether it does. So the next press of the
 * back button does not lead here once more, as it would after a link to that page.
 */
export function useWayBack(): () => boolean {
  const router = useRouter();
  const isFromInside = useFromInside();
  const isLeaving = useRef(false);
  return () => {
    if (!isFromInside()) return false;
    // A second tap would go back once more.
    if (!isLeaving.current) router.back();
    isLeaving.current = true;
    return true;
  };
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
