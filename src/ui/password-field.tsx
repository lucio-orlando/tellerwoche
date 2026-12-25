"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { IconButton } from "./icon-button";
import { TextField, type TextFieldProps } from "./text-field";

export function PasswordField(field: Omit<TextFieldProps, "type" | "end">) {
  const { t } = useI18n();
  const [isShown, setIsShown] = useState(false);
  return (
    <TextField
      // Shown as text, a phone would otherwise correct it.
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      {...field}
      type={isShown ? "text" : "password"}
      end={
        <IconButton
          label={t.fields.showPassword}
          aria-pressed={isShown}
          icon={isShown ? EyeOff : Eye}
          onClick={() => setIsShown(!isShown)}
        />
      }
    />
  );
}
