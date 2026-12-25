"use client";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { IconButton } from "./icon-button";
import { TextField, type TextFieldProps } from "./text-field";

export function PasswordField(field: Omit<TextFieldProps, "type" | "end" | "ref">) {
  const { t } = useI18n();
  const [isShown, setIsShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Hidden again on submit: browsers offer to save passwords only from password fields, and keep
  // what was typed into others for later suggestions.
  useEffect(() => {
    const form = input.current?.form;
    const hide = () => setIsShown(false);
    form?.addEventListener("submit", hide);
    return () => form?.removeEventListener("submit", hide);
  }, []);
  return (
    <TextField
      // Shown as text, a phone would otherwise correct it.
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      {...field}
      ref={input}
      type={isShown ? "text" : "password"}
      end={
        <IconButton
          label={fill(t.actions.show, { field: field.label })}
          aria-pressed={isShown}
          icon={isShown ? EyeOff : Eye}
          onClick={() => setIsShown(!isShown)}
        />
      }
    />
  );
}
