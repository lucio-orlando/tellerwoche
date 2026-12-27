"use client";

import { Download } from "lucide-react";
import { APP_NAME } from "@/app-name";
import { useI18n } from "@/i18n/client";
import { Button } from "@/ui/button";
import { CopyButton } from "@/ui/copy-button";
import { Section } from "@/ui/section";
import { FocusedStep } from "./focused-step";
import { LeaveGuard } from "./leave-guard";

/** Shows new codes until the person says that they are safe. There is no other time to see them. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { t } = useI18n();
  const text = codes.join("\n");
  return (
    <FocusedStep>
      <LeaveGuard />
      <Section title={t.twoFactor.codes} text={t.twoFactor.codesText}>
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(8rem,40%)),1fr))] gap-x-6 text-row font-semibold tabular-nums">
          {codes.map((code) => (
            <li key={code} className="border-b border-line py-2.5">
              {code}
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <div className="flex flex-wrap gap-3 *:max-w-full *:flex-auto">
            <CopyButton text={text} />
            <Button variant="secondary" onClick={() => download(text)}>
              <Download className="size-5 shrink-0" aria-hidden="true" />
              {t.actions.download}
            </Button>
          </div>
          <Button onClick={onDone}>{t.twoFactor.codesDone}</Button>
        </div>
      </Section>
    </FocusedStep>
  );
}

function download(text: string) {
  const url = URL.createObjectURL(new Blob([`${APP_NAME}\n\n${text}\n`], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${APP_NAME.toLowerCase()}-codes.txt`;
  link.click();
  // Some browsers only read it a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
