"use client";

import { useRef, useState } from "react";
import { useFreshPage } from "@/client/use-fresh-page";
import type { Weighing } from "@/domain/weight";
import { AnswerButton } from "@/forms/action-button";
import type { FormState } from "@/forms/form-state";
import { useTimedAction } from "@/forms/use-timed-action";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { DoneNote } from "@/ui/done-note";
import { Section } from "@/ui/section";
import { deleteAllWeightsAction } from "./actions";
import { ChangedNote } from "./changed-note";
import { Course } from "./course";
import { Entries, useFocusOnEntry, WEIGHTS_ID } from "./entries";
import { dayText, kilos } from "./texts";
import { type Change, useWeightChange } from "./use-weight-change";
import { WeightForm } from "./weight-form";

type WeightsProps = { personId: string; weighings: Weighing[]; today: string };

/** Everything about the weight of the person who is signed in. */
export function Weights({ personId, weighings, today }: WeightsProps) {
  useFreshPage();
  const { t, locale } = useI18n();
  const send = useWeightChange(personId, weighings);
  const focusOnEntry = useFocusOnEntry(weighings);
  const undoButton = useRef<HTMLButtonElement>(null);
  /** The last change, until somebody closes the note about it. */
  const [last, setLast] = useState<Change | null>(null);
  const [message, setMessage] = useState<string>();

  const textOf = ({ day, weight, before }: Change) => {
    const [form, shown] = weight === null ? [before === null ? t.weight.removedAlready : t.weight.removed, before] : [t.weight.saved, weight];
    return fill(form, { day: dayText(day, today, locale), weight: shown === null ? "" : kilos(shown, locale) });
  };
  const finish = (change: Change) => {
    const isUndoable = change.before !== change.weight;
    setLast(isUndoable ? change : null);
    setMessage(isUndoable ? undefined : textOf(change));
  };
  const finishUndoing = (day: string, text: string) => {
    setLast(null);
    setMessage(text);
    focusOnEntry(day);
  };
  return (
    <div id={WEIGHTS_ID} tabIndex={-1} className="grid gap-10 outline-none">
      <WeightForm weighings={weighings} today={today} send={send} onDone={finish} />
      <Course weighings={weighings} today={today} />
      <Entries weighings={weighings} today={today} send={send} onDone={finish} focusAfter={undoButton} />
      <Section title={t.weight.whoSees} text={t.weight.privacy}>
        <DeleteAll personId={personId} hasAny={weighings.length > 0} onDone={() => setLast(null)} />
      </Section>
      <DoneNote text={message} onEnd={() => setMessage(undefined)}>
        {last && (
          <ChangedNote
            key={`${last.day} ${last.before} ${last.weight}`}
            text={textOf(last)}
            button={undoButton}
            onUndo={() => send({ day: last.day, weight: last.before, seen: last.weight })}
            onUndone={(text) => finishUndoing(last.day, text)}
            onClose={() => setLast(null)}
          />
        )}
      </DoneNote>
    </div>
  );
}

function DeleteAll({ personId, hasAny, onDone }: { personId: string; hasAny: boolean; onDone: () => void }) {
  const { t } = useI18n();
  const timed = useTimedAction();
  const [state, setState] = useState<FormState>({});
  const [hadAny, setHadAny] = useState(hasAny);
  if (hadAny !== hasAny) {
    setHadAny(hasAny);
    // With a new entry, "all are deleted" is over, also for when that one goes.
    if (hasAny) setState({});
  }
  const [isBusy, setIsBusy] = useState(false);
  const deleteAll = async () => {
    setIsBusy(true);
    const answer = await timed(deleteAllWeightsAction, { person: personId });
    if (answer === "leaving") return;
    setIsBusy(false);
    setState(answer);
    if (!answer.error) onDone();
  };
  if (!hasAny && !state.success) return null;
  return (
    <AnswerButton
      // Another phone can have added one at the same moment.
      state={hasAny && state.success ? {} : state}
      pending={isBusy}
      onPress={() => void deleteAll()}
      label={t.weight.removeAll}
      variant="dangerQuiet"
      ask={{ title: t.weight.removeAllTitle, text: t.weight.removeAllText, tone: "danger" }}
      once={!hasAny}
    />
  );
}
