"use client";

import { Smartphone } from "lucide-react";
import type { ReactNode } from "react";
import { AnswerButton, AnswerMessage } from "@/forms/action-button";
import { FormBody, PAGE_FORM } from "@/forms/action-form";
import { useAction } from "@/forms/use-action";
import { useFormAction } from "@/forms/use-form-action";
import { useI18n } from "@/i18n/client";
import { Button, buttonClass } from "@/ui/button";
import { CopyButton } from "@/ui/copy-button";
import { QrCode } from "@/ui/qr-code";
import { Section } from "@/ui/section";
import { TextField } from "@/ui/text-field";
import { confirmTwoFactorAction, startTwoFactorAction } from "./actions";
import { FocusedStep } from "./focused-step";
import { handingOver } from "./handing-over";

type OnCodes = { onCodes: (codes: string[]) => void };

/** From the explanation to the authenticator app and a first code. `hint` is for whoever has no such app yet. */
export function TwoFactorSetup({ onCodes, hint }: OnCodes & { hint?: string }) {
  const { t } = useI18n();
  return (
    <ConnectPhone onCodes={onCodes} start={t.twoFactor.start} confirm={t.twoFactor.confirm} variant="primary">
      {(button) => (
        <div className="grid gap-5">
          <p>{t.twoFactor.text}</p>
          {hint && <p>{hint}</p>}
          {button}
        </div>
      )}
    </ConnectPhone>
  );
}

type ConnectPhoneProps = OnCodes & {
  /** On the button that begins, and on the one that ends it. */
  start: string;
  confirm: string;
  variant?: "primary";
  /** There is a phone already, and this one takes its place. */
  isNewPhone?: boolean;
  /** What is there before, with the button in it. It makes way for the authenticator app. */
  children: (button: ReactNode) => ReactNode;
};

/** Connects an authenticator app, the first one or that of a new phone. */
export function ConnectPhone({ onCodes, start: label, confirm, variant, isNewPhone, children }: ConnectPhoneProps) {
  const [state, start, pending, isLate] = useAction(startTwoFactorAction, {}, { isOnce: true });
  if (state.error === "twoFactorState") return <StartAgain />;
  if (state.uri && state.secret) return <ConnectApp uri={state.uri} secret={state.secret} submit={confirm} onCodes={onCodes} />;
  const begin = () => start(isNewPhone ? { isNewPhone: "yes" } : {});
  return children(
    <AnswerButton state={state} pending={pending} isLate={isLate} onPress={begin} label={label} variant={variant} />,
  );
}

function ConnectApp({ uri, secret, submit, onCodes }: OnCodes & { uri: string; secret: string; submit: string }) {
  const { t } = useI18n();
  const [state, confirm, pending, isLate] = useFormAction(handingOver(confirmTwoFactorAction, onCodes), {});
  if (state.error === "twoFactorState") return <StartAgain />;
  return (
    <FocusedStep>
      <form action={confirm} {...PAGE_FORM}>
        <FormBody state={state} pending={pending} isLate={isLate} submit={submit} isPage>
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

/** For whoever took too long, or has done it in another tab. The app on the Home Screen has no other way to load a page again. */
function StartAgain() {
  const { t } = useI18n();
  return (
    <FocusedStep>
      <div className="grid gap-5">
        <AnswerMessage state={{ error: "twoFactorState" }} />
        <Button onClick={() => window.location.reload()}>{t.twoFactor.reload}</Button>
      </div>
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
