"use client";

import type { ReactNode, Ref } from "react";
import { useI18n } from "@/i18n/client";
import { useSections } from "../sections";
import { AddItem } from "./add-item";
import { LineGroup, type LinesProps } from "./line-group";
import type { Layout } from "./rows";
import { useColumns } from "./use-columns";

type OpenGroupsProps = {
  open: Layout["open"];
  /** Which of the lines are in view. */
  inView: (ids: string[]) => string[];
  /** Own items belong to no day. While only one is in view, they are hidden, but keep what somebody is typing. */
  isOwnHidden: boolean;
  lines: LinesProps;
  field: Ref<HTMLInputElement | null>;
  onAdd: (text: string) => void;
  /** A hint below. */
  children: ReactNode;
};

/** What is still missing: one department below the other on a phone, and in two columns on wide screens. */
export function OpenGroups({ open, inView, isOwnHidden, lines, field, onAdd, children }: OpenGroupsProps) {
  const { t } = useI18n();
  const sections = useSections();
  const names = new Map(sections.map(({ section, name }) => [section, name]));
  const { isOwnOnLeft, inColumns } = useColumns(open, sections.map(({ section }) => section));
  const own = open.find(({ key }) => key === "own")?.ids ?? [];
  const departments = open.filter(({ key }) => key !== "own").map(({ key, ids }) => ({ key, ids: inView(ids) })).filter(({ ids }) => ids.length > 0);
  const { first, second } = inColumns([...departments, { key: "own", ids: own }]);

  const groupOf = ({ key, ids }: Layout["open"][number]) =>
    key === "own" ? (
      <div key={key} hidden={isOwnHidden} className={ids.length === 0 ? "wide:hidden" : ""}>
        <LineGroup title={t.shopping.own} ids={ids} {...lines}>
          <li className="wide:hidden">
            <AddItem look="line" ref={field} onAdd={onAdd} />
          </li>
        </LineGroup>
      </div>
    ) : (
      <LineGroup key={key} title={names.get(key) ?? t.sections[key]} ids={ids} {...lines} />
    );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5.5 wide:grid-cols-2 wide:grid-rows-[auto_1fr] wide:gap-x-[clamp(1.75rem,3.5vw,3rem)]">
      <div className={COLUMN}>{first.map(groupOf)}</div>
      <div className={`${COLUMN} wide:row-span-2 ${isOwnOnLeft ? "wide:col-start-1" : "wide:col-start-2"}`}>{second.map(groupOf)}</div>
      {/* Below the column without the own items, as those would push it away. */}
      <div className={`empty:hidden ${isOwnOnLeft ? "wide:col-start-2 wide:row-start-1" : "wide:col-start-1 wide:row-start-2"}`}>{children}</div>
    </div>
  );
}

/** Without anything to see in it, it leaves no gap. */
const COLUMN = "grid grid-cols-[minmax(0,1fr)] content-start gap-5.5 not-has-[>:not([hidden])]:hidden";
