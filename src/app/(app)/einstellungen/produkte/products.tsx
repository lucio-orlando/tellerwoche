"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { ProductView } from "@/server/products";
import { buttonClass } from "@/ui/button";
import { DoneNote } from "@/ui/done-note";
import { EmptyState } from "@/ui/empty-state";
import { List } from "@/ui/list";
import { ProductCredit } from "@/ui/product-credit";
import { SearchField } from "@/ui/search-field";
import { amountText, findKnown } from "../../vorrat/pantry-data";
import { ProductSheet } from "./product-sheet";

/** Everything that the household has scanned, by name. */
export function Products({ products }: { products: ProductView[] }) {
  const { t, locale } = useI18n();
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const [note, setNote] = useState<string>();
  const search = typed.trim();
  const shown = search ? find(products, search) : products;
  if (products.length === 0) {
    return (
      <EmptyState title={t.products.empty} text={t.products.emptyText}>
        <Link href="/scannen" className={buttonClass()}>
          {t.scan.title}
        </Link>
      </EmptyState>
    );
  }
  return (
    <div className="grid max-w-2xl gap-5">
      <SearchField ref={field} label={t.products.search} value={typed} onChange={setTyped} />
      <p role="status" className={shown.length > 0 ? "sr-only" : "px-1 text-muted"}>
        {search && (shown.length > 0 ? plural(t.products.results, shown.length, locale) : fill(t.products.nothingFound, { search }))}
      </p>
      {shown.length > 0 && (
        <List>
          {shown.map((product) => (
            <ProductRow key={product.id} product={product} onOpen={() => setOpened(product.id)} />
          ))}
        </List>
      )}
      <ProductCredit text={t.productSource.text} />
      <ProductSheet
        product={products.find(({ id }) => id === opened) ?? null}
        onClose={() => setOpened(null)}
        onSaved={(name) => {
          setOpened(null);
          setNote(fill(t.products.saved, { name }));
        }}
      />
      <DoneNote text={note} onEnd={() => setNote(undefined)} />
    </div>
  );
}

function ProductRow({ product, onOpen }: { product: ProductView; onOpen: () => void }) {
  const i18n = useI18n();
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left -outline-offset-4 hover:bg-enamel-soft wide:px-5"
      >
        <span className="min-w-0 grow">
          <span className="block font-semibold">{product.name}</span>
          <span className="block text-sm text-muted">
            <span lang="de">{product.food.name}</span>, {weightText(product, i18n)}
          </span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
      </button>
    </li>
  );
}

export const weightText = ({ grams }: ProductView, i18n: I18n): string =>
  grams === null ? i18n.t.products.noWeight : amountText(grams, { gramsPerPiece: null }, i18n);

/** By its own name first, then by the food in it or the number on the package. */
function find(products: ProductView[], search: string): ProductView[] {
  const byName = findKnown(products, search);
  const others = products.filter((product) => !byName.includes(product));
  const digits = search.replace(/\s/g, "");
  return [...byName, ...others.filter(({ food, code }) => findKnown([food], search).length > 0 || code.includes(digits))];
}
