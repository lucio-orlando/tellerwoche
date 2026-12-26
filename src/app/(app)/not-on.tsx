"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** For what stands on every page but these. */
export function NotOn({ paths, children }: { paths: string[]; children: ReactNode }) {
  return paths.includes(usePathname()) ? null : children;
}
