import Link from "next/link";
import { z } from "zod";
import type { I18n } from "@/i18n/client";
import { fill, formatDate, plural } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { listSecurityEvents, type SecurityEvent } from "@/server/security-events";
import { buttonClass } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { List, ListRow } from "@/ui/list";
import { SettingsHeader } from "../settings-header";

export const generateMetadata = async () => ({ title: (await getI18n()).t.activity.title });

const query = z.object({ seite: z.coerce.number().int().min(1).max(9999).catch(1) });

export default async function ActivityPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  const i18n = await getI18n();
  const { t } = i18n;
  const { seite: page } = query.parse(await searchParams);
  const { events, hasMore } = await listSecurityEvents(ctx, page);
  return (
    <>
      <SettingsHeader
        title={t.activity.title}
        text={ctx.role === "admin" ? t.activity.textAdmin : t.activity.textMember}
      />
      {events.length === 0 ? (
        <EmptyState title={t.activity.title} text={t.activity.empty} />
      ) : (
        <List>
          {events.map((event) => (
            <ListRow key={event.id} title={t.events[event.type]} text={factsOf(event, i18n)} />
          ))}
        </List>
      )}
      <div className="mt-5 flex flex-wrap gap-3 empty:hidden">
        {page > 1 && <PageLink page={page - 1} label={t.activity.newer} />}
        {hasMore && <PageLink page={page + 1} label={t.activity.older} />}
      </div>
      <p className="mt-4 px-1 text-sm text-muted">{t.activity.kept}</p>
    </>
  );
}

function PageLink({ page, label }: { page: number; label: string }) {
  return (
    <Link href={`/einstellungen/aktivitaet?seite=${page}`} className={`${buttonClass("secondary")} flex-1`}>
      {label}
    </Link>
  );
}

/** Without a name, a link comes from the command for whoever cannot get in: in the app, somebody always creates it. */
const isFromServer = (type: SecurityEvent["type"]) => type === "reset_link_created" || type === "two_factor_disabled_on_server";

function factsOf({ type, person, actor, at, count, address, otherAddresses }: SecurityEvent, { t, locale }: I18n) {
  const date = formatDate(at, locale, { dateStyle: "medium", timeStyle: "short" });
  const from = address && fill(t.activity.from, { address });
  return [
    person,
    actor ? fill(t.activity.by, { name: actor }) : isFromServer(type) && t.activity.byServer,
    count > 1 ? fill(t.activity.times, { count, date }) : date,
    from && (otherAddresses > 0 ? `${from} ${plural(t.activity.moreAddresses, otherAddresses, locale)}` : from),
  ]
    .filter(Boolean)
    .join(" · ");
}
