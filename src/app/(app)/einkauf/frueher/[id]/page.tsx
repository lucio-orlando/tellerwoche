import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { dateOf } from "@/domain/dates";
import { formatDays } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { getI18n } from "@/server/i18n";
import { getList } from "@/server/shopping";
import { List } from "@/ui/list";
import { ListHeading } from "@/ui/list-heading";
import { PageHeader } from "@/ui/page-header";
import { rowsOf } from "../../rows";
import { amountText, settledText } from "../../texts";

type Params = { params: Promise<{ id: string }> };

export const generateMetadata = async () => ({ title: (await getI18n()).t.shopping.earlier });

/** What became of a closed list. Nothing on it can be changed. */
export default async function EarlierListPage({ params }: Params) {
  const list = await openList(params);
  if (!list.isClosed) redirect("/einkauf");
  const i18n = await getI18n();
  const { earlier, closed } = i18n.t.shopping;
  const title = formatDays(dateOf(list.startDate), dateOf(list.endDate), i18n.locale, "long");
  const rows = rowsOf(list.items);
  const groups = [
    { state: "needed", title: closed.notBought },
    { state: "bought", title: closed.bought },
    { state: "have", title: closed.have },
  ].map((group) => ({ ...group, rows: rows.filter(({ state }) => state === group.state) }));
  return (
    <>
      {/* In letters of this size, "28 de diciembre" is wider than a small phone. */}
      <PageHeader title={title.replaceAll("de\u00a0", "de ")} back={{ href: "/einkauf/frueher", label: earlier }} />
      <div className="grid gap-6">
        {groups.map(
          ({ state, title, rows: lines }) =>
            lines.length > 0 && (
              <section key={state} aria-labelledby={state}>
                <ListHeading id={state}>{title}</ListHeading>
                <List>
                  {lines.map((row) => (
                    <li key={row.id} className="flex min-h-14 items-center justify-between gap-4 px-4 py-2.5 wide:px-5">
                      <span className="min-w-0">
                        <span lang={row.origin === "plan" ? "de" : undefined} className="block text-row font-semibold">
                          {row.text}
                        </span>
                        {row.settled && <span className="block text-sm text-muted">{settledText(row, i18n)}</span>}
                      </span>
                      {row.grams !== null && <span className="shrink-0 font-medium text-muted tabular-nums">{amountText(row.grams, row.portions, i18n)}</span>}
                    </li>
                  ))}
                </List>
              </section>
            ),
        )}
      </div>
    </>
  );
}

async function openList(params: Params["params"]) {
  const { id } = await params;
  const ctx = await requireMember();
  try {
    return await getList(ctx, id);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof z.ZodError) notFound();
    throw error;
  }
}
