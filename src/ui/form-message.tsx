import { CircleAlert, CircleCheck } from "lucide-react";
import type { ReactNode } from "react";

const TONES = {
  error: { role: "alert", Icon: CircleAlert, colors: "bg-danger-soft text-danger" },
  success: { role: "status", Icon: CircleCheck, colors: "bg-success-soft text-success" },
};

/** The result of a whole form. An error of one field belongs to that field. */
export function FormMessage({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  const { role, Icon, colors } = TONES[tone];
  return (
    // Focusable by script, so that keyboard users land on it after a failed attempt.
    <p role={role} tabIndex={-1} className={`flex gap-2.5 rounded-control px-3.5 py-3 font-medium ${colors}`}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}
