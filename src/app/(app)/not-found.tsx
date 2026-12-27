import { SettingsLink } from "@/ui/settings-link";
import { NotFoundState } from "../not-found-state";

/** Inside the layout, like `error.tsx`. */
export default function AppNotFound() {
  return (
    <>
      <div className="@container flex justify-end">
        <SettingsLink />
      </div>
      <NotFoundState />
    </>
  );
}
