import { ShieldAlert } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import type { FormAction } from "@/forms/form-state";
import { PageOf } from "@/forms/page-of";
import { fill, formatDate } from "@/i18n/format";
import { getResetNotice, type ResetNotice } from "@/server/accounts";
import { cookieName, isPutAway } from "@/server/cookies";
import type { MemberCtx } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getPasswordNotice } from "@/server/password-notice";
import { getTwoFactor } from "@/server/two-factor";
import { buttonClass } from "@/ui/button";
import { Section } from "@/ui/section";
import { DismissButton } from "./dismiss-button";
import { dismissPasswordNoticeAction, dismissResetNoticeAction } from "./einstellungen/passwort/actions";
import { dismissTwoFactorNoticeAction, postponeTwoFactorAction } from "./einstellungen/zwei-faktor/actions";
import { NotOn } from "./not-on";

const TWO_FACTOR = "/einstellungen/zwei-faktor";
const PASSWORD = "/einstellungen/passwort";

/**
 * Tells members what others did to their login or are trying to, on every page until they have seen it. Administrators
 * can reset every login, so without two-factor login they are asked to turn it on.
 */
export async function LoginNotices({ ctx }: { ctx: MemberCtx }) {
  const { t, locale } = await getI18n();
  const [isPasswordKnown, { isOn, wasRemoved }, reset] = await Promise.all([
    getPasswordNotice(ctx), getTwoFactor(ctx), getResetNotice(ctx),
  ]);
  const isLater = isPutAway((await cookies()).get(cookieName("two_factor_later"))?.value, ctx.userId);
  const textOf = ({ createdBy, createdAt }: ResetNotice) => {
    const date = formatDate(createdAt, locale, { dateStyle: "medium", timeStyle: "short" });
    const origin = createdBy
      ? fill(t.resetNotice.byPerson, { name: createdBy, date })
      : fill(t.resetNotice.byServer, { date });
    return `${origin} ${t.resetNotice.advice}`;
  };
  // The most urgent comes first.
  return (
    <PageOf person={ctx.personId}>
      {isPasswordKnown && (
        <NotOn paths={[PASSWORD]}>
          <Notice
            title={t.passwordNotice.title}
            text={t.passwordNotice.text}
            next={{ href: PASSWORD, label: t.password.title }}
            dismiss={dismissPasswordNoticeAction}
            dismissLabel={t.actions.dismiss}
          />
        </NotOn>
      )}
      {wasRemoved && (
        <Notice
          title={t.twoFactor.removed}
          text={t.twoFactor.removedText}
          next={{ href: TWO_FACTOR, label: t.twoFactor.setUpAgain }}
          dismiss={dismissTwoFactorNoticeAction}
          dismissLabel={t.actions.dismiss}
        />
      )}
      {reset && (
        <Notice
          title={t.resetNotice.title}
          text={textOf(reset)}
          next={{ href: PASSWORD, label: t.password.title }}
          dismiss={dismissResetNoticeAction}
          dismissLabel={t.actions.dismiss}
        />
      )}
      {ctx.role === "admin" && !isOn && !wasRemoved && !isLater && (
        // Neither where it leads, nor above the first question of a new login.
        <NotOn paths={[TWO_FACTOR, "/willkommen"]}>
          <Notice
            title={t.twoFactor.advised}
            text={t.twoFactor.advisedText}
            next={{ href: TWO_FACTOR, label: t.twoFactor.start }}
            dismiss={postponeTwoFactorAction}
            dismissLabel={t.twoFactor.later}
          />
        </NotOn>
      )}
    </PageOf>
  );
}

type NoticeProps = {
  title: string;
  text: string;
  next: { href: string; label: string };
  dismiss: FormAction;
  dismissLabel: string;
};

function Notice({ title, text, next, dismiss, dismissLabel }: NoticeProps) {
  return (
    <div className="mb-6 max-w-xl">
      <Section title={title} text={text} icon={ShieldAlert}>
        <div className="grid gap-3">
          <Link href={next.href} className={buttonClass()}>
            {next.label}
          </Link>
          <DismissButton action={dismiss} label={dismissLabel} />
        </div>
      </Section>
    </div>
  );
}
