"use client";

import { type FormEvent, useState } from "react";
import { MAX_PACKAGE_GRAMS } from "@/domain/label";
import type { FormState } from "@/forms/form-state";
import { readGrams } from "@/forms/typed-number";
import { useTimedAction } from "@/forms/use-timed-action";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { ProductView } from "@/server/products";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { Sheet, SheetBody, SheetFooter, SheetHeader, useAskBeforeClosing, useSheetLock } from "@/ui/sheet";
import { TextField } from "@/ui/text-field";
import { FoodPicker } from "../../vorrat/food-picker";
import { writeWeight } from "../../vorrat/pantry-data";
import { changeProductAction } from "./actions";
import { weightText } from "./weight-text";

type ProductSheetProps = {
  /** As it is stored now, also after somebody else has changed it. */
  product: ProductView | null;
  onClose: () => void;
  onSaved: (name: string) => void;
};

/** Changes the name, the food and the weight of a product. */
export function ProductSheet({ product, onClose, onSaved }: ProductSheetProps) {
  return (
    <Sheet open={product !== null} onClose={onClose}>
      {product && <ProductForm key={product.id} product={product} onClose={onClose} onSaved={onSaved} />}
    </Sheet>
  );
}

function ProductForm({ product, onClose, onSaved }: ProductSheetProps & { product: ProductView }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const texts = t.scan.sheet;
  const timed = useTimedAction();
  const [draft, setDraft] = useState(() => ({
    name: product.name, food: product.food, grams: product.grams === null ? "" : writeWeight(product.grams, locale),
  }));
  const [isTouched, setIsTouched] = useState(false);
  const [isChecked, setIsChecked] = useState(false);
  const [error, setError] = useState<FormState["error"]>();
  const [isSaving, setIsSaving] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  useSheetLock(isSaving);
  useAskBeforeClosing(isTouched ? () => setIsLeaving(true) : null);

  const change = (next: Partial<typeof draft>) => {
    if (isSaving) return;
    setDraft({ ...draft, ...next });
    setIsTouched(true);
    setIsChecked(false);
  };
  const grams = readGrams(draft.grams);
  const isNameMissing = draft.name.trim() === "";
  const isWeightWrong = grams !== null && !(grams > 0 && grams <= MAX_PACKAGE_GRAMS);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;
    const form = event.currentTarget;
    setIsChecked(true);
    setError(undefined);
    if (isNameMissing || isWeightWrong) return void setTimeout(() => form.querySelector<HTMLElement>("[aria-invalid]")?.focus());
    setIsSaving(true);
    const state = await timed(changeProductAction, {
      id: product.id, version: String(product.version), name: draft.name, food: draft.food.id, grams: grams === null ? "" : String(grams),
    });
    if (state === "leaving") return;
    setIsSaving(false);
    if (state.error) setError(state.error);
    else onSaved(draft.name.trim());
  };
  const now = [product.name, product.food.name, weightText(product, i18n)].join(", ");
  return (
    <form onSubmit={submit} noValidate className="contents">
      <SheetHeader title={product.name}>
        <p className="-mt-4 text-muted tabular-nums">{product.code}</p>
      </SheetHeader>
      <SheetBody>
        <div className="grid gap-6">
          <TextField
            label={t.products.name}
            error={isChecked && isNameMissing ? t.products.nameMissing : undefined}
            autoComplete="off"
            maxLength={100}
            value={draft.name}
            onChange={(event) => change({ name: event.target.value })}
          />
          <TextField
            label={texts.weight}
            hint={texts.weightHint}
            error={isChecked && isWeightWrong ? texts.weightWrong : undefined}
            required={false}
            inputMode="decimal"
            autoComplete="off"
            maxLength={12}
            value={draft.grams}
            onChange={(event) => change({ grams: event.target.value })}
          />
          <section className="grid gap-3">
            <h3 className="font-semibold">{t.products.food}</h3>
            <FoodPicker chosen={draft.food} onChoose={(food) => change({ food })} />
          </section>
          <p className="text-sm text-muted">{fill(t.products.booked, { food: product.food.name })}</p>
        </div>
      </SheetBody>
      <SheetFooter>
        {error && <FormMessage tone="error">{error === "conflict" ? fill(t.products.conflict, { now }) : t.errors[error]}</FormMessage>}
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
