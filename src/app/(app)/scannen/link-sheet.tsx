"use client";

import { type FormEvent, useState } from "react";
import { MAX_PACKAGE_GRAMS } from "@/domain/label";
import type { Section } from "@/domain/food";
import type { Macros } from "@/domain/nutrition";
import { decimalNumber } from "@/forms/typed-number";
import { useI18n } from "@/i18n/client";
import { fill, formatNumber } from "@/i18n/format";
import { Button } from "@/ui/button";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { ProductCredit } from "@/ui/product-credit";
import { Sheet, SheetBody, SheetFooter, SheetHeader, useAskBeforeClosing, useSheetLock } from "@/ui/sheet";
import { TextField } from "@/ui/text-field";
import { FoodPicker, type PickedFood } from "../vorrat/food-picker";
import { readGrams, writeWeight } from "../vorrat/pantry-data";
import { NUTRIENTS, type OwnFood, OwnFoodFields } from "./own-food-fields";
import { useScans } from "./scan-provider";
import type { Link, LinkResult, Missing, ScanEntry } from "./scan-store";
import { titleOf } from "./scan-texts";

type LinkSheetProps = { entry: ScanEntry | null; onClose: () => void };

/** Asks once what is in a package. The camera stays on behind it. */
export function LinkSheet({ entry, onClose }: LinkSheetProps) {
  const { store } = useScans();
  const close = () => {
    onClose();
    // It can be booked without anybody knowing, and the same question tells.
    if (entry?.packages[0]?.isUnsure) store.retry(entry.id);
  };
  const isWeightOnly = entry?.missing?.result === "needs_weight";
  return (
    <Sheet open={entry !== null} onClose={close} isShort={isWeightOnly}>
      {entry && <LinkForm key={entry.id} entry={entry} missing={entry.missing!} onClose={close} />}
    </Sheet>
  );
}

/** What a package says about itself, as far as somebody has entered it at Open Food Facts. */
function factsOf(missing: Missing) {
  if (missing.result === "needs_food") return missing;
  return { name: null, grams: null, per100g: {} as Partial<Macros>, suggestion: null };
}

type Problem = "food" | "grams" | "name" | (typeof NUTRIENTS)[number];

function LinkForm({ entry, missing, onClose }: { entry: ScanEntry; missing: Missing; onClose: () => void }) {
  const { t, locale } = useI18n();
  const texts = t.scan.sheet;
  const { store } = useScans();
  const [facts] = useState(() => factsOf(missing));
  const { suggestion } = facts;
  // A name that only sounds alike is not chosen for somebody who just taps on "Save".
  const [food, setFood] = useState<PickedFood | null>(suggestion && suggestion.confidence !== "fuzzy" ? suggestion : null);
  const [own, setOwn] = useState<OwnFood | null>(null);
  /** What was typed stays while somebody looks at the existing foods. */
  const [isOwn, setIsOwn] = useState(false);
  const [name, setName] = useState("");
  const [grams, setGrams] = useState(facts.grams === null ? "" : writeWeight(facts.grams, locale));
  const [isTouched, setIsTouched] = useState(false);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [answer, setAnswer] = useState<LinkResult | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  useSheetLock(isSaving);
  useAskBeforeClosing(isTouched ? () => setIsLeaving(true) : null);
  const weighed = missing.result === "needs_weight" ? missing.food : null;
  // Once somebody has read the question, it is not asked again, also if the next answer is lost.
  const [areValuesSure, setAreValuesSure] = useState(false);

  /** Whatever changes, the last answer was about something else. */
  const change = <T,>(set: (value: T) => void) => (value: T) => {
    if (isSaving) return;
    set(value);
    setIsTouched(true);
    setProblems([]);
    setAnswer(null);
    setAreValuesSure(false);
  };
  const show = (nextIsOwn: boolean) => {
    setIsOwn(nextIsOwn);
    setProblems([]);
    setAnswer(null);
    setAreValuesSure(false);
    if (!nextIsOwn || own) return;
    const write = (value: number | undefined) => (value === undefined ? "" : formatNumber(value, locale, { useGrouping: false }));
    const per100g = Object.fromEntries(NUTRIENTS.map((nutrient) => [nutrient, write(facts.per100g[nutrient])])) as OwnFood["per100g"];
    setOwn({ name: facts.name ?? name, section: "sonstiges", per100g });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;
    const form = event.currentTarget;
    const link: Link = {
      barcode: entry.code!,
      name: facts.name ?? (name.trim() || null),
      grams: grams.trim() === "" ? null : readGrams(grams),
      food: weighed ? { id: weighed.id } : isOwn && own ? readOwn(own, areValuesSure) : { id: food?.id ?? "" },
    };
    const wrong = problemsOf(link, weighed !== null);
    setProblems(wrong);
    if (wrong.length > 0) return focusProblem(form);
    setIsSaving(true);
    const result = await store.link(entry.id, link);
    setIsSaving(false);
    if ("result" in result && result.result === "booked") return onClose();
    setAnswer(result);
    // Then only the weight is still asked for, and everything else is saved.
    if ("result" in result && result.result === "needs_weight") setIsTouched(false);
    if ("result" in result && (result.result === "no_values" || result.result === "odd_energy")) setAreValuesSure(true);
    if ("fields" in result && result.fields?.length) {
      setProblems(result.fields as Problem[]);
      focusProblem(form);
    }
  };

  const errorOf = (field: Problem, text: string) => (problems.includes(field) ? text : undefined);
  const weightField = (
    <TextField
      label={texts.weight}
      hint={texts.weightHint}
      error={errorOf("grams", texts.weightWrong)}
      required={false}
      inputMode="decimal"
      autoComplete="off"
      maxLength={12}
      value={grams}
      onChange={(event) => change(setGrams)(event.target.value)}
      onFocus={(event) => event.target.select()}
    />
  );
  return (
    <form onSubmit={submit} noValidate className="contents">
      <SheetHeader title={titleOf(entry, t)}>
        <p className="-mt-4 text-muted tabular-nums">{entry.code}</p>
      </SheetHeader>
      <SheetBody>
        <div className="grid gap-6">
          {weighed ? (
            <>
              <p>{fill(texts.weightNeeded, { food: weighed.name })}</p>
              {weightField}
            </>
          ) : isOwn && own ? (
            <>
              <OwnFoodFields food={own} problems={problems} onChange={change(setOwn)} />
              {weightField}
              <div>
                <Button variant="secondary" onClick={() => show(false)}>
                  {texts.existing}
                </Button>
              </div>
            </>
          ) : (
            <>
              <section className="grid gap-3">
                <h3 className="text-lg font-bold [font-stretch:80%]">{texts.whatIsIt}</h3>
                <FoodPicker chosen={food} suggested={suggestion} onChoose={change(setFood)} />
                {problems.includes("food") && <FormMessage tone="error">{texts.choose}</FormMessage>}
                <div>
                  <Button variant="secondary" onClick={() => show(true)}>
                    {texts.ownFood}
                  </Button>
                </div>
              </section>
              {weightField}
              {facts.name === null && (
                <TextField
                  label={texts.productName}
                  hint={texts.productNameHint}
                  required={false}
                  autoComplete="off"
                  maxLength={100}
                  value={name}
                  onChange={(event) => change(setName)(event.target.value)}
                />
              )}
            </>
          )}
          {missing.result === "needs_food" && <ProductCredit text={t.productSource.text} />}
        </div>
      </SheetBody>
      <SheetFooter>
        <Answer answer={answer} />
        <PendingButton type="submit" pending={isSaving}>
          {t.actions.save}
        </PendingButton>
      </SheetFooter>
      <ConfirmDialog
        open={isLeaving}
        onOpenChange={setIsLeaving}
        title={texts.discardTitle}
        text={texts.discardText}
        confirm={texts.discard}
        tone="danger"
        onConfirm={onClose}
      />
    </form>
  );
}

/** What went wrong with all of it. What is wrong with a field stands there. */
function Answer({ answer }: { answer: LinkResult | null }) {
  const { t } = useI18n();
  if (!answer) return null;
  if ("result" in answer) {
    const { zeroNutrients, oddEnergy } = t.scan.sheet;
    const question = answer.result === "no_values" ? zeroNutrients : answer.result === "odd_energy" ? oddEnergy : null;
    return question && <FormMessage tone="error">{question}</FormMessage>;
  }
  if (answer.fields?.length) return null;
  const { failures, sheet } = t.scan;
  const isSignedOut = answer.error === "signedOut" || answer.error === "otherPerson";
  const text =
    answer.error === "unconfirmed" ? sheet.lost
    : answer.error === "signedOut" || answer.error === "otherPerson" ? failures[answer.error]
    : answer.code ? t.errors[answer.code]
    : t.errors.unavailable;
  return (
    <>
      <FormMessage tone="error">{text}</FormMessage>
      {isSignedOut && (
        <a href="/login" target="_blank" rel="noopener" className="inline-flex min-h-11 items-center font-semibold text-enamel underline">
          {t.login.newTab}
        </a>
      )}
    </>
  );
}

/** An empty value is unknown and never 0, and the server refuses it. */
function readOwn({ name, section, per100g }: OwnFood, areValuesSure: boolean): Link["food"] {
  const values = Object.fromEntries(NUTRIENTS.map((nutrient) => [nutrient, decimalNumber(per100g[nutrient])]));
  return { name: name.trim(), section: section as Section, per100g: values as Macros, areValuesSure };
}

/** What can be told without the server, which has the last word. */
function problemsOf({ food, grams }: Link, isWeightNeeded: boolean): Problem[] {
  const problems: Problem[] = [];
  if ("id" in food && !food.id) problems.push("food");
  if ("per100g" in food) {
    if (!food.name) problems.push("name");
    problems.push(...NUTRIENTS.filter((nutrient) => food.per100g[nutrient] === null || Number.isNaN(food.per100g[nutrient])));
  }
  if (grams === null ? isWeightNeeded : !(grams > 0 && grams <= MAX_PACKAGE_GRAMS)) problems.push("grams");
  return problems;
}

/** Once the fields show what is wrong with them. */
const focusProblem = (form: HTMLElement) =>
  void setTimeout(() => form.querySelector<HTMLElement>("[aria-invalid], [role=alert]")?.focus());
