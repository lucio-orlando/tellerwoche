import { type RefObject, useEffect, useEffectEvent } from "react";

/** What somebody has typed into a field of the page before its scripts were there. No event tells about it any more. */
export function useTypedEarly(field: RefObject<HTMLInputElement | null>, onTyped: (typed: string) => void) {
  const take = useEffectEvent(() => {
    const input = field.current;
    if (input && input.value !== input.defaultValue) onTyped(input.value);
  });
  useEffect(() => take(), []);
}
