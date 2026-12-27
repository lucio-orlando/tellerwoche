import { z } from "zod";
import { NUTRIENTS } from "@/domain/nutrition";
import { DoneMessage } from "@/forms/done-message";
import { PageOf } from "@/forms/page-of";
import type { I18n } from "@/i18n/client";
import { fill, formatDate, formatNumber } from "@/i18n/format";
import { listInvitations } from "@/server/access-tokens";
import { type MemberCtx, requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { listLogins } from "@/server/logins";
import { listPeople, type PersonView } from "@/server/people";
import type { Goals } from "@/server/person-rows";
import { List, ListRow } from "@/ui/list";
import { Section } from "@/ui/section";
import { SettingsHeader } from "../settings-header";
import { inviteAction } from "./actions";
import { AddPersonForm } from "./add-person-form";
import { InvitationList } from "./invitation-list";
import { LinkButton } from "./link-button";

export const generateMetadata = async () => ({ title: (await getI18n()).t.people.title });

/** What was just completed elsewhere, see actions.ts. */
const query = z.object({ done: z.enum(["loginRemoved", "personRemoved"]).optional().catch(undefined) });

export default async function PeoplePage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  const i18n = await getI18n();
  const { t } = i18n;
  const isAdmin = ctx.role === "admin";
  const { done } = query.parse(await searchParams);
  const [people, logins] = await Promise.all([listPeople(ctx), isAdmin ? listLogins(ctx) : []]);
  const admins = new Set(logins.filter(({ role }) => role === "admin").map(({ personId }) => personId));

  const factsOf = (person: PersonView) =>
    [
      admins.has(person.id) && t.people.admin,
      !person.hasLogin && t.people.noLogin,
      person.goals ? goalsText(person.goals, i18n) : t.goals.hidden,
    ].filter(Boolean);
  return (
    <PageOf person={ctx.personId}>
      <SettingsHeader title={t.people.title} text={t.people.text} />
      <div className="grid gap-10">
        {done && <DoneMessage success={done} />}
        <List>
          {people.map((person) => (
            <ListRow
              key={person.id}
              title={person.id === ctx.personId ? fill(t.people.you, { name: person.name }) : person.name}
              text={factsOf(person).join(" · ")}
              href={hrefOf(person, ctx)}
            />
          ))}
        </List>
        {isAdmin && <Invitations ctx={ctx} i18n={i18n} />}
        {isAdmin && (
          <Section title={t.people.add} text={t.people.addText}>
            <AddPersonForm />
          </Section>
        )}
      </div>
    </PageOf>
  );
}

/** Administrators open everyone else to manage them. One's own row leads to the goals it shows. */
function hrefOf({ id }: PersonView, ctx: MemberCtx) {
  if (id === ctx.personId) return "/einstellungen/ziele";
  return ctx.role === "admin" ? `/einstellungen/personen/${id}` : undefined;
}

function goalsText(goals: Goals, { t, locale }: I18n) {
  const amounts = NUTRIENTS.flatMap((name) => {
    const amount = goals[name];
    return amount === null ? [] : fill(t.goals.amounts[name], { amount: formatNumber(amount, locale) });
  });
  return amounts.join(", ") || t.goals.none;
}

async function Invitations({ ctx, i18n: { t, locale } }: { ctx: MemberCtx; i18n: I18n }) {
  const invitations = (await listInvitations(ctx)).map(({ id, name, expiresAt }) => ({
    id,
    title: name ? fill(t.people.forPerson, { name }) : t.people.forNewPerson,
    text: fill(t.people.validUntil, { date: formatDate(expiresAt, locale) }),
  }));
  return (
    <>
      <Section title={t.people.invite} text={t.people.inviteText}>
        <LinkButton
          action={inviteAction}
          label={t.people.inviteSubmit}
          title={t.link.invitation}
          text={t.link.invitationText}
        />
      </Section>
      <InvitationList invitations={invitations} />
    </>
  );
}
