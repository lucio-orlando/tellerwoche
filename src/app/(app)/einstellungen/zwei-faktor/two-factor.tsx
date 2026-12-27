"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RecoveryCodes } from "./recovery-codes";
import { TwoFactorSettings } from "./two-factor-settings";
import { TwoFactorSetup } from "./two-factor-setup";

/**
 * Keeps new recovery codes on the screen until they are saved. The server may send the page again
 * at any time, for example with a renewed session, and by then two-factor login is already on.
 */
export function TwoFactor({ isOn, recoveryCodesLeft, canTurnOff }: { isOn: boolean; recoveryCodesLeft: number; canTurnOff: boolean }) {
  const router = useRouter();
  const [codes, setCodes] = useState<string[]>();
  if (codes) {
    const finish = () => {
      setCodes(undefined);
      router.refresh();
    };
    return <RecoveryCodes codes={codes} onDone={finish} />;
  }
  return isOn ? (
    <TwoFactorSettings recoveryCodesLeft={recoveryCodesLeft} canTurnOff={canTurnOff} onCodes={setCodes} />
  ) : (
    <TwoFactorSetup onCodes={setCodes} />
  );
}
