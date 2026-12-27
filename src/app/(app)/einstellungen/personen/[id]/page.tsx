import { notFound, redirect } from "next/navigation";
import { isOnServer } from "@/env";
import type { I18n } from "@/i18n/client";
import { ActionButton } from "@/forms/action-button";
import { PageOf } from "@/forms/page-of";
import { fill } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { idInput } from "@/server/ids";
import { type Login, listLogins } from "@/server/logins";
import { getManagedGoals, listPeople, type PersonView } from "@/server/people";
import { PageHeader } from "@/ui/page-header";
import { Section } from "@/ui/section";
import { VisibilitySwitch } from "../../visibility-switch";
import {
  inviteAction, removeLoginAction, removePersonAction, resetLinkAction, setRoleAction, turnOffTwoFactorAction,
} from "../actions";
import { LinkButton } from "../link-button";
import { PersonForm } from "../person-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.people.title });

/** Where administrators manage somebody else. */
export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMember();
  const { data: id } = idInput.safeParse((await params).id);
  if (!id) notFound();
  if (id === ctx.personId) redirect("/einstellungen/profil");
  if (ctx.role !== "admin") notFound();
  const { t } = await getI18n();
  const person = (await listPeople(ctx)).find((view) => view.id === id);
  if (!person) notFound();
  const login = (await listLogins(ctx)).find(({ personId }) => personId === id);
  const managed = person.hasLogin ? null : await getManagedGoals(ctx, id);
  return (
    <PageOf person={ctx.personId}>
      <PageHeader title={person.name} back={{ href: "/einstellungen/personen", label: t.people.title }} />
      <div className="grid gap-10">
        <PersonForm personId={id} name={person.name} goals={managed && managed.goals} />
        {managed && (
          <Section title={t.goals.visibility}>
            <VisibilitySwitch
              personId={id}
              isVisible={managed.isVisible === true}
              label={fill(t.goals.visibleOf, { name: person.name })}
            />
          </Section>
        )}
        {login ? <LoginSections login={login} name={person.name} t={t} /> : <InviteSection person={person} t={t} />}
        <LeaveSection person={person} t={t} />
      </div>
    </PageOf>
  );
}

function InviteSection({ person: { id, name }, t }: { person: PersonView; t: I18n["t"] }) {
  return (
    <Section title={t.person.login} text={fill(t.person.withoutLogin, { name })}>
      <LinkButton
        action={inviteAction}
        fields={{ personId: id }}
        label={t.people.inviteSubmit}
        title={t.link.invitation}
        text={t.link.invitationText}
      />
    </Section>
  );
}

/** For somebody who no longer eats here. Their login alone can be removed as well. */
function LeaveSection({ person: { id, name, hasLogin }, t }: { person: PersonView; t: I18n["t"] }) {
  const gone = hasLogin ? t.person.leaveGoneWithLogin : t.person.leaveGone;
  return (
    <Section title={t.person.leave} text={fill(t.person.leaveText, { name })}>
      <ActionButton
        action={removePersonAction}
        fields={{ personId: id }}
        label={t.person.leave}
        variant="dangerQuiet"
        ask={{ title: fill(t.person.leaveTitle, { name }), text: fill(t.person.leaveWarning, { name, gone }), tone: "danger" }}
      />
    </Section>
  );
}

function LoginSections({ login, name, t }: { login: Login; name: string; t: I18n["t"] }) {
  const { userId, email, role, hasTwoFactor } = login;
  const isAdmin = role === "admin";
  const say = (message: string) => fill(message, { name, email });
  return (
    <>
      <Section title={t.person.reset} text={say(t.person.resetText)}>
        <LinkButton
          action={resetLinkAction}
          fields={{ userId }}
          label={t.person.resetSubmit}
          title={t.link.reset}
          text={say(t.link.resetText)}
        />
      </Section>
      {hasTwoFactor && (
        <Section title={t.person.lostPhone} text={say(t.person.lostPhoneText)}>
          <ActionButton
            action={turnOffTwoFactorAction}
            fields={{ userId }}
            label={t.person.lostPhoneSubmit}
            once
            ask={{ title: t.person.lostPhoneTitle, text: say(isOnServer() ? t.person.lostPhoneWarningOnServer : t.person.lostPhoneWarning), tone: "danger" }}
          />
        </Section>
      )}
      <Section title={t.person.role} text={say(isAdmin ? t.person.isAdmin : t.person.isMember)}>
        <ActionButton
          action={setRoleAction}
          fields={{ userId, role: isAdmin ? "member" : "admin" }}
          label={isAdmin ? t.person.endAdmin : t.person.makeAdmin}
          ask={
            isAdmin
              ? { title: say(t.person.endAdminTitle), text: say(t.person.endAdminText), tone: "danger" }
              : { title: say(t.person.makeAdminTitle), text: [say(t.person.makeAdminText), !hasTwoFactor && !isOnServer() && say(t.person.makeAdminTwoFactor)].filter(Boolean).join(" "), tone: "primary" }
          }
        />
      </Section>
      <Section title={t.person.remove} text={say(t.person.removeText)}>
        <ActionButton
          action={removeLoginAction}
          fields={{ userId }}
          label={t.person.remove}
          variant="dangerQuiet"
          ask={{ title: say(t.person.removeTitle), text: say(t.person.removeWarning), tone: "danger" }}
        />
      </Section>
    </>
  );
}
