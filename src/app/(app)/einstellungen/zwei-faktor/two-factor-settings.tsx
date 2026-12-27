"use client";

import { ActionButton, AnswerButton } from "@/forms/action-button";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { Section } from "@/ui/section";
import { disableTwoFactorAction, renewCodesAction } from "./actions";
import { handingOver } from "./handing-over";

type TwoFactorSettingsProps = { recoveryCodesLeft: number; onCodes: (codes: string[]) => void };

/** What can be done once two-factor login is on. */
export function TwoFactorSettings({ recoveryCodesLeft, onCodes }: TwoFactorSettingsProps) {
  const { t, locale } = useI18n();
  const [state, renew, pending, isLate] = useAction(handingOver(renewCodesAction, onCodes), {}, { isOnce: true });
  return (
    <div className="grid gap-10">
      <Section title={t.twoFactor.codes} text={plural(t.twoFactor.codesLeft, recoveryCodesLeft, locale)}>
        <AnswerButton
          state={state}
          pending={pending}
          isLate={isLate}
          onPress={() => renew()}
          label={t.twoFactor.renew}
          ask={{ title: t.twoFactor.renewTitle, text: t.twoFactor.renewText, tone: "primary" }}
        />
      </Section>
      <Section title={t.twoFactor.turnOff} text={t.twoFactor.turnOffText}>
        <ActionButton
          action={disableTwoFactorAction}
          label={t.twoFactor.turnOff}
          variant="dangerQuiet"
          ask={{ title: t.twoFactor.turnOffTitle, text: t.twoFactor.turnOffWarning, tone: "danger" }}
        />
      </Section>
    </div>
  );
}
