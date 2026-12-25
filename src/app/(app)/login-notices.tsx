import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { fill, formatDate } from "@/i18n/format";
import { getResetNotice, type ResetNotice } from "@/server/accounts";
import type { MemberCtx } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getTwoFactor } from "@/server/two-factor";
import { buttonClass } from "@/ui/button";
import { Section } from "@/ui/section";
import { DismissForm } from "./dismiss-form";
import { dismissResetNoticeAction } from "./einstellungen/passwort/actions";
import { dismissTwoFactorNoticeAction } from "./einstellungen/zwei-faktor/actions";

/** Tells members what others did to their login, on every page until they have seen it. */
export async function LoginNotices({ ctx }: { ctx: MemberCtx }) {
  const { t, locale } = await getI18n();
  const [{ wasRemoved }, reset] = await Promise.all([getTwoFactor(ctx), getResetNotice(ctx)]);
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
          next={{ href: "/einstellungen/zwei-faktor", label: t.twoFactor.setUpAgain }}
          dismiss={dismissTwoFactorNoticeAction}
        />
      )}
      {reset && (
        <Notice
          title={t.resetNotice.title}
          text={textOf(reset)}
          next={{ href: "/einstellungen/passwort", label: t.password.title }}
          dismiss={dismissResetNoticeAction}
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
};

function Notice({ title, text, next, dismiss }: NoticeProps) {
  return (
    <div className="mb-6 max-w-xl">
      <Section title={title} text={text} icon={ShieldAlert}>
        <div className="grid gap-3">
          <Link href={next.href} className={buttonClass()}>
            {next.label}
          </Link>
          <DismissForm action={dismiss} />
        </div>
      </Section>
    </div>
  );
}
