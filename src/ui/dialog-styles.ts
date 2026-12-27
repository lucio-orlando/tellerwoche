/**
 * In the dark, what lies above the page differs little from it, so it has an edge there. Forced colours show it as well.
 * In the light it is see-through, with no line of the surface around the area of a day.
 */
export const edgeClass = "border-[color:light-dark(transparent,var(--outline))] bg-clip-padding";

/** Shared by both kinds of dialog: a sheet within reach of the thumb on phones, centred on wide screens. */
export const overlayClass = "fixed inset-0 animate-fade scrim";

export const contentClass =
  `fixed inset-x-0 bottom-0 mx-auto grid max-h-[85dvh] max-w-md animate-rise gap-4 overflow-y-auto rounded-t-[1.75rem] border-t min-[28rem]:border-x wide:border-b ${edgeClass} bg-ground px-[min(1.25rem,6.25vw)] pt-6 pb-safe-5 outline-none wide:inset-y-0 wide:my-auto wide:h-fit wide:rounded-[1.75rem] wide:p-6`;
