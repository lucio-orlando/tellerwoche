"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { SuccessCode } from "@/messages";
import { AnswerMessage } from "./action-button";
import { useFocusOnAnswer } from "./action-form";
import type { FormState } from "./form-state";

/** Says what just worked, after an action that led to another page. */
export function DoneMessage({ success }: { success: SuccessCode }) {
  const path = usePathname();
  const [state] = useState<FormState>({ success });
  const body = useFocusOnAnswer<HTMLDivElement>(state);
  // Without ?done, so that coming back to the page does not repeat the message.
  useEffect(() => window.history.replaceState(null, "", path), [path]);
  return (
    <div ref={body}>
      <AnswerMessage state={state} />
    </div>
  );
}
