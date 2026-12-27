"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { signOutAction } from "@/app/(app)/actions";
import { RecoveryCodes } from "@/app/(app)/einstellungen/zwei-faktor/recovery-codes";
import { TwoFactorSetup } from "@/app/(app)/einstellungen/zwei-faktor/two-factor-setup";
import { useI18n } from "@/i18n/client";
import { Button, buttonClass } from "@/ui/button";

/** Keeps the recovery codes on the screen until they are saved, although the way into the app is open by then. */
export function SecondStep({ isOn }: { isOn: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [codes, setCodes] = useState<string[]>();
  if (codes) return <RecoveryCodes codes={codes} onDone={() => router.replace("/")} />;
  if (isOn) {
    return (
      <div className="grid gap-5">
        <Link href="/" className={buttonClass()}>
          {t.secondStep.goOn}
        </Link>
        {/* If the answer with the codes got lost, nobody has ever seen them. */}
        <p>{t.secondStep.codesLost}</p>
        <Link href="/einstellungen/zwei-faktor" className={buttonClass("secondary")}>
          {t.secondStep.newCodes}
        </Link>
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      <TwoFactorSetup onCodes={setCodes} hint={t.secondStep.apps} />
      <form action={signOutAction} className="grid">
        <Button type="submit" variant="secondary">
          {t.actions.signOut}
        </Button>
      </form>
    </div>
  );
}
