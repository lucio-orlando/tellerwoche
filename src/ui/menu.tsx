"use client";

import { Ellipsis, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useRef, useState } from "react";
import { buttonClass } from "./button";
import { edgeClass } from "./dialog-styles";
import { useQuestion } from "./sheet";

export type MenuItem = {
  label: string;
  icon: LucideIcon;
  /** Deletes something. It stands below a line. */
  isDanger?: boolean;
  onChoose: () => void;
};

type MenuProps = {
  label: string;
  items: MenuItem[];
  /** Something is on its way, and until then it does not open. The dots keep the focus. */
  isPending?: boolean;
};

/**
 * Three dots, and behind them what is done seldom. In a sheet, the menu is a part of it, as a screen reader takes nothing
 * beside the sheet for its own, and Escape and the back button close only the menu. What is chosen happens once the dots
 * have the focus again, so that a question that it opens can give it back.
 */
export function Menu({ label, items, isPending }: MenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const beside = useRef<HTMLDivElement>(null);
  const chosen = useRef<MenuItem>(null);
  const change = (opens: boolean) => {
    if (isPending) return;
    setSheet(button.current?.closest<HTMLElement>("[role=dialog]") ?? null);
    setIsOpen(opens);
  };
  useQuestion(isOpen, () => setIsOpen(false));
  return (
    <DropdownMenu.Root open={isOpen} onOpenChange={change}>
      <DropdownMenu.Trigger
        ref={button}
        aria-disabled={isPending || undefined}
        // A finger that only scrolls begins with a press as well, so that alone does not open it.
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => change(true)}
        className={`${buttonClass("secondary")} px-0!`}
      >
        <Ellipsis className="size-6" aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={sheet}>
        <div className="contents">
          {/* Radix closes the menu as soon as a finger is down beside it, and the rest of the tap would press what is there. This takes all of the tap. */}
          <div ref={beside} onClick={() => setIsOpen(false)} className="pointer-events-auto fixed inset-0" />
          <DropdownMenu.Content
            loop
            align="end"
            sideOffset={8}
            collisionBoundary={sheet}
            collisionPadding={12}
            onPointerDownOutside={(event) => event.target === beside.current && event.preventDefault()}
            onCloseAutoFocus={(event) => {
              // Radix would give the dots the focus after this, and take it from what was chosen.
              event.preventDefault();
              button.current?.focus();
              chosen.current?.onChoose();
              chosen.current = null;
            }}
            className={`max-h-(--radix-dropdown-menu-content-available-height) min-w-[min(15rem,var(--radix-dropdown-menu-content-available-width))] max-w-(--radix-dropdown-menu-content-available-width) animate-fade overflow-y-auto rounded-[1.25rem] border bg-ground p-2 shadow-[0_0.5rem_2rem_#2a1f3a40] outline-none ${edgeClass}`}
          >
            {items.map((item) => (
              <DropdownMenu.Item
                key={item.label}
                onSelect={() => {
                  chosen.current = item;
                }}
                className={`flex min-h-13 cursor-pointer items-center gap-3 rounded-field px-3 py-2 font-semibold hyphens-auto select-none focus-visible:-outline-offset-3 data-highlighted:bg-quiet not-focus-visible:outline-none ${item.isDanger ? "relative mt-3 text-danger before:absolute before:inset-x-3 before:-top-1.5 before:border-t before:border-line" : ""}`}
              >
                <item.icon className="size-5.5 max-w-[7.5vw] shrink-0" aria-hidden="true" />
                <span className="min-w-0">{item.label}</span>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </div>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
