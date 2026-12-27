import { APP_NAME } from "@/app-name";
import { Plate } from "./plate";

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5 text-[1.5rem] leading-none font-extrabold tracking-[-0.02em] whitespace-nowrap">
      <Plate isColourful className="size-9.5" />
      {APP_NAME}
    </span>
  );
}
