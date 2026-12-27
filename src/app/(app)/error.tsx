"use client";

import { SettingsLink } from "@/ui/settings-link";
import { ErrorState } from "../error-state";

/** Inside the layout, so the navigation stays. On a phone, the settings button is in the header of the page, which is gone here. */
export default function AppErrorPage() {
  return (
    <>
      <div className="@container flex justify-end">
        <SettingsLink />
      </div>
      <ErrorState />
    </>
  );
}
