import type { ReactNode } from "react";

/**
 * For what stands above the bar: whatever gets the focus in it comes out from behind the bar, where that stays in sight.
 * It has to stand in the same `@container`. The height is a property, as many a part of it is a narrower container itself,
 * and exactly that of one row of buttons: beside notes on a low screen, every bit of room counts.
 */
export const aboveActionBar = "max-wide:@min-[18rem]:screen-high:[--bar:4.75rem] **:scroll-mb-(--bar,0px)";

/**
 * What there is to do on a page, such as adding something or saving. On a phone it stays in sight right above the
 * navigation, solid, so that nothing shines through. On wide screens it is a part of the page, and where there is little
 * room, on a low screen or with large text, it scrolls along.
 *
 * It has to be the last child of a `@container` with the whole width of the page. Its buttons share a row, and a text
 * in a `<p>` gets one of its own.
 */
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="bottom-[calc(var(--navigation,0px)+env(safe-area-inset-bottom)+var(--notes,0px))] -mx-4 mt-6 flex flex-wrap gap-2 bg-ground px-4 py-3 *:flex-auto max-wide:@min-[18rem]:screen-high:sticky wide:mx-0 wide:px-0 [&>p]:basis-full">
      {children}
    </div>
  );
}
