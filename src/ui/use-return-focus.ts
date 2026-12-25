import { useLayoutEffect, useRef } from "react";

/**
 * Gives the focus back to whatever opened a dialog, with a handler for `onCloseAutoFocus`. Radix
 * only does so for its own trigger buttons.
 */
export function useReturnFocus(open: boolean) {
  const opener = useRef<Element>(null);
  // This runs before Radix shows the content, so a field with `autoFocus` cannot be mistaken for it.
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement;
  }, [open]);
  return (event: Event) => {
    event.preventDefault();
    if (opener.current instanceof HTMLElement) opener.current.focus();
  };
}
