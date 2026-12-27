"use client";

import { Smartphone } from "lucide-react";
import { AnswerButton } from "@/forms/action-button";
import { FormBody, PAGE_FORM } from "@/forms/action-form";
import { useAction } from "@/forms/use-action";
import { useFormAction } from "@/forms/use-form-action";
import { useI18n } from "@/i18n/client";
import { buttonClass } from "@/ui/button";
import { CopyButton } from "@/ui/copy-button";
import { QrCode } from "@/ui/qr-code";
import { Section } from "@/ui/section";
import { TextField } from "@/ui/text-field";
import { confirmTwoFactorAction, startTwoFactorAction } from "./actions";
import { FocusedStep } from "./focused-step";
import { handingOver } from "./handing-over";

type OnCodes = { onCodes: (codes: string[]) => void };

/** From the explanation to the authenticator app and a first code. */
export function TwoFactorSetup({ onCodes }: OnCodes) {
  const { t } = useI18n();
  const [state, start, pending, isLate] = useAction(startTwoFactorAction, {}, { isOnce: true });
  if (state.uri && state.secret) return <ConnectApp uri={state.uri} secret={state.secret} onCodes={onCodes} />;
  return (
    <div>
      <p className="mb-5">{t.twoFactor.text}</p>
      <AnswerButton
        state={state}
        pending={pending}
        isLate={isLate}
        onPress={() => start()}
        label={t.twoFactor.start}
        variant="primary"
      />
    </div>
  );
}

function ConnectApp({ uri, secret, onCodes }: OnCodes & { uri: string; secret: string }) {
  const { t } = useI18n();
  const [state, confirm, pending, isLate] = useFormAction(handingOver(confirmTwoFactorAction, onCodes), {});
  return (
    <FocusedStep>
      <form action={confirm} {...PAGE_FORM}>
        <FormBody state={state} pending={pending} isLate={isLate} submit={t.twoFactor.confirm} isPage>
          {(field) => (
            <Section title={t.twoFactor.scan} text={t.twoFactor.scanText}>
              {/* A phone cannot scan its own screen, so there the app comes first. Only one of the two is ever shown. */}
              <div className="grid grid-cols-[minmax(0,1fr)] wide:hidden">
                <OpenApp uri={uri} />
              </div>
              <QrCode text={uri} label={t.twoFactor.qrCode} />
              <div className="hidden wide:grid">
                <OpenApp uri={uri} />
              </div>
              <div className="grid gap-3">
                <dl>
                  <dt className="font-semibold">{t.twoFactor.secret}</dt>
                  {/* In groups of four, as it may have to be typed on another device. */}
                  <dd className="mt-1 text-row font-semibold tabular-nums">{secret.match(/.{1,4}/g)?.join(" ")}</dd>
                </dl>
                <CopyButton text={secret} />
              </div>
              <TextField
                label={t.fields.code}
                hint={t.twoFactor.codeHint}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                {...field("code")}
              />
            </Section>
          )}
        </FormBody>
      </form>
    </FocusedStep>
  );
}

function OpenApp({ uri }: { uri: string }) {
  const { t } = useI18n();
  return (
    <a href={uri} className={buttonClass("secondary")}>
      <Smartphone className="size-5 shrink-0" aria-hidden="true" />
      {/* With large text on a small phone, even one word is too long. */}
      <span className="min-w-0 wrap-anywhere hyphens-auto">{t.twoFactor.openApp}</span>
    </a>
  );
}
