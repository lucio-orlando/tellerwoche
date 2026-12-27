"use client";

import { ArrowDown, ArrowUp, type LucideIcon, PencilLine } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { MAX_SECTION_NAME_LENGTH, type Section } from "@/domain/food";
import { tidyLines } from "@/domain/tidy-lines";
import { AnswerMessage } from "@/forms/action-button";
import { useFocusOnAnswer } from "@/forms/action-form";
import type { FormState } from "@/forms/form-state";
import { useTimedAction } from "@/forms/use-timed-action";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { ShopSection } from "@/server/sections";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { listClass } from "@/ui/list";
import { PendingButton } from "@/ui/pending-button";
import { TextField } from "@/ui/text-field";
import { saveSectionsAction } from "./actions";

/**
 * Somebody chooses a section and moves it with two buttons that stay where they are, so that pressing one
 * again never hits another section. `stored` is what the next save replaces, also after a conflict.
 */
export function SectionsForm({ stored }: { stored: ShopSection[] }) {
  const { t } = useI18n();
  const [sections, setSections] = useState(stored);
  const [chosen, setChosen] = useState<Section>();
  const [isRenaming, setIsRenaming] = useState(false);
  const [moved, setMoved] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const timed = useTimedAction();
  const [answer, setAnswer] = useState<FormState>({});
  const [isBusy, setIsBusy] = useState(false);
  const body = useFocusOnAnswer<HTMLDivElement>(answer);

  const nameOf = ({ section, label }: ShopSection) => label ?? t.sections[section];
  const place = sections.findIndex(({ section }) => section === chosen);
  const current = sections[place];
  const isUnsaved = JSON.stringify(sections) !== JSON.stringify(stored);
  const move = (by: 1 | -1) => {
    const next = sections.toSpliced(place, 1).toSpliced(place + by, 0, current!);
    setSections(next);
    setMoved(fill(t.shopSections.moved, { name: nameOf(current!), place: place + by + 1, count: sections.length }));
    // Once it has moved, and only if it would be out of view.
    requestAnimationFrame(() => list.current?.children[place + by]?.scrollIntoView({ block: "nearest" }));
  };
  const rename = (label: string | null) => {
    setSections(sections.with(place, { ...current!, label }));
    setIsRenaming(false);
  };
  const save = async () => {
    setIsBusy(true);
    const next = await timed(saveSectionsAction, { sections: JSON.stringify(sections), seen: JSON.stringify(stored) });
    if (next === "leaving") return;
    setAnswer(next);
    setIsBusy(false);
  };
  const canMove = (by: 1 | -1) => current !== undefined && sections[place + by] !== undefined;
  return (
    <div ref={body} data-page-form="" className="grid grow grid-rows-[1fr_auto] gap-4">
      {/* What has the focus or moves comes out from behind the bar, where that stays in sight: the same sum as in its place below. */}
      <fieldset className="**:scroll-mb-[clamp(0rem,(100dvh-34rem-var(--notes,0px))*99,13.5rem)]">
        <legend className="mb-3 text-pretty text-muted">{t.shopSections.choose}</legend>
        <ol ref={list} className={listClass}>
          {sections.map((one, index) => (
            <li key={one.section} className="scroll-mt-4 has-checked:before:hidden">
              {/* In ink, like everything that is chosen. Forced colours take the surface away, and the thick ring stays. */}
              <label className="group flex min-h-12 cursor-pointer items-center gap-4 px-4 py-2 -outline-offset-4 outline-ink not-has-checked:hover:bg-quiet has-checked:bg-ink has-checked:text-ground has-focus-visible:outline-3 has-checked:outline-ground wide:px-5 wide:has-checked:rounded-day">
                <input
                  type="radio"
                  name="section"
                  checked={one.section === chosen}
                  onChange={() => setChosen(one.section)}
                  className="size-5 shrink-0 appearance-none rounded-full border-2 border-outline outline-none checked:border-6 checked:border-ground"
                />
                <span className="min-w-0 grow text-row font-semibold hyphens-auto">{nameOf(one)}</span>
                <span className="text-muted tabular-nums group-has-checked:text-ground">{index + 1}</span>
              </label>
            </li>
          ))}
        </ol>
      </fieldset>
      {/* In reach of the thumb, above the navigation and the notes. Where less than 34 rem are left, it would hide the list:
          then the distance is so far below zero that it stays at its place behind it. The distance is that of the end of the
          page, so that the bar only ever grows upwards, and no button moves under the finger. Nothing of the list shows below it. */}
      <div className="sticky -mx-4 bottom-[min(var(--navigation)+env(safe-area-inset-bottom)+var(--notes,0px),(100dvh-34rem-var(--notes,0px))*99)] bg-ground after:absolute after:inset-x-0 after:top-full after:h-6 after:bg-ground wide:-mx-5 wide:-mb-4 wide:pb-4 wide:bottom-[min(1.5rem+var(--notes,0px),(100dvh-34rem-var(--notes,0px))*99)]">
        <div className="grid gap-3 px-4 py-3 wide:px-5">
          {/* At its place behind the list, the bar grows downwards, so there this keeps its height. */}
          <p role="status" className="min-h-5 text-center text-sm text-muted [@media(min-height:34rem)]:min-h-0 [@media(min-height:34rem)]:empty:absolute">
            {isUnsaved ? t.shopSections.unsaved : answer.success && t.success[answer.success]}
          </p>
          {answer.error && <AnswerMessage state={answer} />}
          <div role="group" aria-label={current && nameOf(current)} className="flex flex-wrap gap-2 *:max-w-full *:grow *:basis-22">
            <Tool icon={ArrowUp} label={t.shopSections.up} onPress={canMove(-1) ? () => move(-1) : undefined} />
            <Tool icon={ArrowDown} label={t.shopSections.down} onPress={canMove(1) ? () => move(1) : undefined} />
            <Tool icon={PencilLine} label={t.shopSections.rename} onPress={current && (() => setIsRenaming(true))} />
          </div>
          <PendingButton pending={isBusy} onClick={() => void save()}>
            {t.actions.save}
          </PendingButton>
        </div>
      </div>
      <p aria-live="polite" className="sr-only">
        {moved}
      </p>
      {current && (
        <Dialog
          open={isRenaming}
          onOpenChange={setIsRenaming}
          title={t.shopSections.rename}
          text={fill(t.shopSections.nameHint, { name: t.sections[current.section] })}
        >
          <NameForm name={nameOf(current)} usual={t.sections[current.section]} onRename={rename} />
        </Dialog>
      )}
    </div>
  );
}

/** Without `onPress` there is nothing to do, but it keeps the focus, so that a keyboard does not lose its place. */
function Tool({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress?: () => void }) {
  return (
    <button
      type="button"
      aria-disabled={onPress ? undefined : true}
      onClick={onPress}
      className="grid min-h-14 justify-items-center gap-0.5 rounded-full bg-quiet px-1 py-1.5 text-sm font-semibold text-ink select-none hover:bg-line forced-colors:border-2 aria-disabled:pointer-events-none aria-disabled:opacity-60"
    >
      <Icon className="size-5" aria-hidden="true" />
      {label}
    </button>
  );
}

/** A name that is empty or the usual one follows the language of whoever reads it. */
function NameForm({ name, usual, onRename }: { name: string; usual: string; onRename: (label: string | null) => void }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState(name);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // As the server does it, or the saved name would look like another one.
    const label = tidyLines(typed).join(" ");
    onRename(label === "" || label === usual ? null : label);
  };
  return (
    <form onSubmit={submit} className="grid gap-5">
      <TextField
        label={t.shopSections.name}
        required={false}
        autoComplete="off"
        maxLength={MAX_SECTION_NAME_LENGTH}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <Button type="submit">{t.shopSections.renameSubmit}</Button>
    </form>
  );
}
