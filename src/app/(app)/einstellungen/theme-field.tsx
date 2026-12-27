"use client";

import { Contrast, Moon, Sun } from "lucide-react";
import { startTransition, useLayoutEffect, useOptimistic } from "react";
import { AnswerMessage } from "@/forms/action-button";
import { useFocusOnAnswer } from "@/forms/action-form";
import { LateNote } from "@/forms/late-note";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import type { Theme } from "@/theme";
import { Segments } from "@/ui/segments";
import { saveThemeAction } from "./theme-actions";

/** Light, dark or as the device. The page changes with the press, and goes back if that cannot be saved. */
export function ThemeField({ saved }: { saved: Theme }) {
  const { t } = useI18n();
  const [state, save, , isLate] = useAction(saveThemeAction, {});
  const [theme, setTheme] = useOptimistic(saved);
  const body = useFocusOnAnswer<HTMLDivElement>(state);
  useLayoutEffect(() => {
    show(theme);
    // Whoever is sent to the login instead has chosen nothing.
    return () => show(saved);
  }, [theme, saved]);
  const change = (next: Theme) =>
    startTransition(() => {
      setTheme(next);
      save({ theme: next });
    });
  const texts = t.settings.theme;
  return (
    <div ref={body} className="@container grid gap-3">
      <AnswerMessage state={state} />
      <Segments
        label={texts.title}
        options={[
          { value: "light", label: texts.light, icon: Sun },
          { value: "dark", label: texts.dark, icon: Moon },
          { value: "auto", label: texts.auto, icon: Contrast },
        ]}
        value={theme}
        onChange={change}
      />
      <LateNote isLate={isLate} about="press" />
    </div>
  );
}

/** As the server writes it into the page, see src/app/layout.tsx. */
function show(theme: Theme) {
  const { dataset } = document.documentElement;
  if (theme === "auto") delete dataset.theme;
  else dataset.theme = theme;
}
