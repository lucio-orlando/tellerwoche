"use client";

import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { buttonClass } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { PageHeader } from "@/ui/page-header";

/** The very first visit. Without a plan, there is nothing yet from which a list could be made. */
export function NoList({ hasPlan }: { hasPlan: boolean }) {
  const { title, first } = useI18n().t.shopping;
  return (
    <>
      <PageHeader title={title} isPlace />
      <EmptyState title={first.title} text={hasPlan ? first.text : first.noPlanText}>
        <div className="flex flex-wrap justify-center gap-3">
          {!hasPlan && (
            <Link href="/" className={buttonClass()}>
              {first.toWeek}
            </Link>
          )}
          <Link href="/einkauf/check" className={buttonClass(hasPlan ? "primary" : "secondary")}>
            {hasPlan ? first.action : first.withoutPlan}
          </Link>
        </div>
      </EmptyState>
    </>
  );
}
