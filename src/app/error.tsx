"use client";

import { ErrorState } from "./error-state";

export default function ErrorPage() {
  return (
    <main className="grid min-h-dvh place-content-center pr-safe-4 pl-safe-4">
      <ErrorState />
    </main>
  );
}
