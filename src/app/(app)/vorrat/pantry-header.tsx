import type { ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { SettingsLink } from "@/ui/settings-link";
import { ScanLink } from "./scan-link";

type PantryHeaderProps = {
  isScanQuiet: boolean;
  /** The search. */
  children: ReactNode;
};

/**
 * The search stays in sight, unless large text or a low screen leaves no room. On a phone, the title above it scrolls
 * away. On wide screens, title, search and scanning share a line that stays as a whole, so that no row shows beside the
 * search. So that both work with the same parts, some boxes are only there in one of the two.
 */
export function PantryHeader({ isScanQuiet, children }: PantryHeaderProps) {
  const { t } = useI18n();
  return (
    <header className={`max-wide:contents ${WIDE_LINE}`}>
      {/* Above the strip that hides the rows below the clock of the phone. */}
      <div className="relative z-11 flex items-start gap-2">
        <h1 className="min-w-0 grow text-xl @max-[20rem]:text-beside-settings-xl">{t.stock.title}</h1>
        <SettingsLink />
      </div>
      <div className={`${PHONE_BLOCK} wide:w-85`}>{children}</div>
      <div className="ml-auto max-wide:hidden">
        <ScanLink isQuiet={isScanQuiet} />
      </div>
    </header>
  );
}

/** Both reach a little beyond the rows, whose surface under a finger does so too. */
const PHONE_BLOCK =
  "max-wide:relative max-wide:z-10 max-wide:-mx-4 max-wide:bg-ground max-wide:px-4 max-wide:pt-3.5 max-wide:pb-3 " +
  // Below the clock of the phone, with a strip behind that.
  "max-wide:@min-[15rem]:screen-high:sticky max-wide:@min-[15rem]:screen-high:top-[env(safe-area-inset-top)] " +
  "max-wide:before:absolute max-wide:before:inset-x-0 max-wide:before:bottom-full max-wide:before:h-[env(safe-area-inset-top)] max-wide:before:bg-ground";
const WIDE_LINE =
  "wide:z-10 wide:-mx-5 wide:-mt-3 wide:flex wide:flex-wrap wide:items-center wide:gap-x-7 wide:gap-y-2 wide:bg-ground wide:px-5 wide:pt-3 wide:pb-3 " +
  // Below the bar with the navigation.
  "wide:screen-high:sticky wide:screen-high:top-19";
