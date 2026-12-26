import { ShieldAlert } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { fill, formatDate } from "@/i18n/format";
import { getResetNotice, type ResetNotice } from "@/server/accounts";
import { cookieName, isPutAway } from "@/server/cookies";
import type { MemberCtx } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getTwoFactor } from "@/server/two-factor";
import { buttonClass } from "@/ui/button";
import { Section } from "@/ui/section";
import { DismissForm } from "./dismiss-form";
import { dismissResetNoticeAction } from "./einstellungen/passwort/actions";
import { dismissTwoFactorNoticeAction, postponeTwoFactorAction } from "./einstellungen/zwei-faktor/actions";
import { NotOn } from "./not-on";

const TWO_FACTOR = "/einstellungen/zwei-faktor";

/**
 * Tells members what others did to their login, on every page until they have seen it. Administrators can reset every
 * login, so without two-factor login they are asked to turn it on.
 */
export async function LoginNotices({ ctx }: { ctx: MemberCtx }) {
  const { t, locale } = await getI18n();
  const [{ isOn, wasRemoved }, reset] = await Promise.all([getTwoFactor(ctx), getResetNotice(ctx)]);
  const isLater = isPutAway((await cookies()).get(cookieName("two_factor_later"))?.value, ctx.userId);
  const textOf = ({ createdBy, createdAt }: ResetNotice) => {
    const date = formatDate(createdAt, locale, { dateStyle: "medium", timeStyle: "short" });
    const origin = createdBy
      ? fill(t.resetNotice.byPerson, { name: createdBy, date })
      : fill(t.resetNotice.byServer, { date });
    return `${origin} ${t.resetNotice.advice}`;
  };
  return (
    <>
      {wasRemoved && (
        <Notice
          title={t.twoFactor.removed}
          text={t.twoFactor.removedText}
          next={{ href: TWO_FACTOR, label: t.twoFactor.setUpAgain }}
          dismiss={dismissTwoFactorNoticeAction}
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
      {reset && (
        <Notice
          title={t.resetNotice.title}
          text={textOf(reset)}
          next={{ href: "/einstellungen/passwort", label: t.password.title }}
          dismiss={dismissResetNoticeAction}
          dismissLabel={t.actions.dismiss}
        />
      )}
    </>
  );
}

type NoticeProps = {
  title: string;
  text: string;
  next: { href: string; label: string };
  dismiss: () => Promise<void>;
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
          <DismissForm action={dismiss} label={dismissLabel} />
        </div>
      </Section>
    </div>
  );
}
