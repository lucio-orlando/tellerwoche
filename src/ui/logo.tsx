import { APP_NAME } from "@/app-name";
import { Plate } from "./plate";

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5 text-row font-bold whitespace-nowrap">
      <Plate className="size-8" />
      {APP_NAME}
    </span>
  );
}
