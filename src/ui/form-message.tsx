import { Check, CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

const TONES = {
  error: { role: "alert", Icon: CircleAlert, color: "text-danger" },
  success: { role: "status", Icon: Check, color: "text-ink" },
};

/** The result of a whole form. An error of one field belongs to that field. */
export function FormMessage({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  const { role, Icon, color } = TONES[tone];
  return (
    // Focusable by script, so that keyboard users land on it after a failed attempt.
    <p role={role} tabIndex={-1} className={`flex gap-2 rounded-tag font-medium ${color}`}>
      <Icon className="mt-0.5 size-5 shrink-0" strokeWidth={tone === "success" ? 3 : 2.25} aria-hidden="true" />
      {children}
    </p>
  );
}
