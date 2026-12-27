import { type RefObject, useEffect, useRef } from "react";

/**
 * Whoever types one number after the other goes on seeing the field, though what stands above it gets longer. Whoever
 * has scrolled away stays there. To be called in the component of the field, which is drawn again with what is above.
 */
export function useKeptInSight(field: RefObject<HTMLElement | null>) {
  const wasInSight = useRef(true);
  useEffect(() => {
    const look = () => {
      const { top, bottom } = field.current!.getBoundingClientRect();
      wasInSight.current = top >= 0 && bottom <= innerHeight;
    };
    addEventListener("scroll", look, { passive: true });
    return () => removeEventListener("scroll", look);
  }, [field]);
  useEffect(() => {
    if (wasInSight.current && document.activeElement === field.current) field.current?.scrollIntoView({ block: "nearest" });
  });
}
