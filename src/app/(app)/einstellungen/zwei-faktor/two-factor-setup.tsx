"use client";

import { Smartphone } from "lucide-react";
import { AnswerButton } from "@/forms/action-button";
import { FormBody } from "@/forms/action-form";
import { useAction } from "@/forms/use-action";
import { useFormAction } from "@/forms/use-form-action";
import { useI18n } from "@/i18n/client";
import { buttonClass } from "@/ui/button";
import { Card } from "@/ui/card";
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
    <Card>
      <p className="mb-5">{t.twoFactor.text}</p>
      <AnswerButton
        state={state}
        pending={pending}
        isLate={isLate}
        onPress={() => start()}
        label={t.twoFactor.start}
        variant="primary"
      />
    </Card>
  );
}

function ConnectApp({ uri, secret, onCodes }: OnCodes & { uri: string; secret: string }) {
  const { t } = useI18n();
  const [state, confirm, pending, isLate] = useFormAction(handingOver(confirmTwoFactorAction, onCodes), {});
  return (
    <FocusedStep>
      <Section title={t.twoFactor.scan} text={t.twoFactor.scanText}>
        {/* A phone cannot scan its own screen, so there the app comes first. Only one of the two is ever shown. */}
        <div className="grid grid-cols-[minmax(0,1fr)] wide:hidden">
          <OpenApp uri={uri} variant="primary" />
        </div>
        <QrCode text={uri} label={t.twoFactor.qrCode} />
        <div className="hidden wide:grid">
          <OpenApp uri={uri} variant="secondary" />
        </div>
        <div className="grid gap-3">
          <dl className="grid gap-1.5">
            <dt className="font-semibold">{t.twoFactor.secret}</dt>
            {/* In groups of four, as it may have to be typed on another device. */}
            <dd className="rounded-control bg-ground px-4 py-3 font-medium">{secret.match(/.{1,4}/g)?.join(" ")}</dd>
          </dl>
          <CopyButton text={secret} />
        </div>
        <form action={confirm}>
          <FormBody state={state} pending={pending} isLate={isLate} submit={t.twoFactor.confirm}>
            {(field) => (
              <TextField
                label={t.fields.code}
                hint={t.twoFactor.codeHint}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                {...field("code")}
              />
            )}
          </FormBody>
        </form>
      </Section>
    </FocusedStep>
  );
}

function OpenApp({ uri, variant }: { uri: string; variant: "primary" | "secondary" }) {
  const { t } = useI18n();
  return (
    <a href={uri} className={buttonClass(variant)}>
      <Smartphone className="size-5 shrink-0" aria-hidden="true" />
      {/* With large text on a small phone, even one word is too long. */}
      <span className="min-w-0 wrap-anywhere hyphens-auto">{t.twoFactor.openApp}</span>
    </a>
  );
}
