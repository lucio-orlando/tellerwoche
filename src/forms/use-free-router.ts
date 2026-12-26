import { useRouter } from "next/navigation";

/**
 * For when nobody waits for the answer of a server action any more. The router still would, and everything else after
 * it. Going to where we are takes the place of that.
 */
export function useFreeRouter() {
  const router = useRouter();
  return () => router.replace(`${location.pathname}${location.search}`, { scroll: false });
}
