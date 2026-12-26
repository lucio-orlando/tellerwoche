/**
 * A checkbox in the colours of the app, as browsers draw an empty one in a brownish grey in the dark. The tick is made
 * of borders and not a picture, so it is there at once, without a connection as well, and stays visible in forced
 * colours. One that cannot be ticked is dashed and see-through, as a paler one is hard to notice in the dark.
 */
export const checkboxClass =
  "grid size-6 shrink-0 appearance-none place-items-center rounded-[0.3rem] border-2 border-outline bg-surface " +
  "checked:border-enamel checked:bg-enamel indeterminate:border-enamel indeterminate:bg-enamel " +
  "disabled:not-checked:not-indeterminate:border-dashed disabled:not-checked:not-indeterminate:bg-transparent " +
  "disabled:checked:opacity-60 disabled:indeterminate:opacity-60 " +
  "before:hidden checked:before:block indeterminate:before:block before:h-3.25 before:w-1.75 before:-translate-y-0.5 before:rotate-45 " +
  "before:border-r-[0.1875rem] before:border-b-[0.1875rem] before:border-on-enamel " +
  "indeterminate:before:h-0 indeterminate:before:w-3 indeterminate:before:translate-y-0 indeterminate:before:rotate-0 indeterminate:before:border-r-0";
