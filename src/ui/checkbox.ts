/**
 * A checkbox in the colours of the app, as browsers draw an empty one in a brownish grey in the dark. The tick is made
 * of borders and not a picture, so it is there at once, without a connection as well, and stays visible in forced
 * colours. One that cannot be ticked is dotted and see-through, as a paler one is hard to notice in the dark.
 */
export const checkboxClass =
  "grid size-7 shrink-0 appearance-none place-items-center rounded-[0.5625rem] border-[2.5px] border-ink bg-ground " +
  "checked:bg-ink indeterminate:bg-ink " +
  "disabled:not-checked:not-indeterminate:border-dotted disabled:not-checked:not-indeterminate:border-outline disabled:not-checked:not-indeterminate:bg-transparent " +
  "disabled:checked:opacity-60 disabled:indeterminate:opacity-60 " +
  "before:hidden checked:before:block indeterminate:before:block before:h-4 before:w-2.25 before:-translate-y-0.5 before:rotate-45 " +
  "before:border-r-[0.21875rem] before:border-b-[0.21875rem] before:border-ground " +
  "indeterminate:before:h-0 indeterminate:before:w-3.5 indeterminate:before:translate-y-0 indeterminate:before:rotate-0 indeterminate:before:border-r-0";
