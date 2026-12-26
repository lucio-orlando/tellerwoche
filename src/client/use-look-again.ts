import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { askServer } from "./ask-server";

/**
 * Gets the page again with what is stored by now, where nobody has asked for that themselves. Only if it can come:
 * without a connection or a session, `router.refresh()` would put an error of the browser or the login in its place,
 * and all that was typed would be gone. The page then stays, and the next thing that somebody does says what is wrong.
 */
export function useLookAgain(): () => void {
  const router = useRouter();
  return useCallback(() => {
    void askServer("/api/session").then(({ ok }) => ok && router.refresh(), () => {});
  }, [router]);
}
