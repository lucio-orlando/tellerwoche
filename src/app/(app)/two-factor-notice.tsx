import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { getI18n } from "@/server/i18n";
import { Button, buttonClass } from "@/ui/button";
import { Section } from "@/ui/section";
import { dismissNoticeAction } from "./einstellungen/zwei-faktor/actions";

/** Tells members that an administrator turned off their two-factor login, until they have seen it. */
export async function TwoFactorNotice() {
  const { t } = await getI18n();
  return (
    <div className="mb-6 max-w-xl">
      <Section title={t.twoFactor.removed} text={t.twoFactor.removedText} icon={ShieldAlert}>
        <div className="grid gap-3">
          <Link href="/einstellungen/zwei-faktor" className={buttonClass()}>
            {t.twoFactor.setUpAgain}
          </Link>
          <form action={dismissNoticeAction} className="grid">
            <Button type="submit" variant="secondary">
              {t.twoFactor.dismiss}
            </Button>
          </form>
        </div>
      </Section>
    </div>
  );
}
