import { Plus } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/ui/button";

type AddLinkProps = {
  text: string;
  /** Says more than the text. */
  label?: string;
  /** Where something else is the main button. */
  isQuiet?: boolean;
};

export function AddLink({ text, label, isQuiet }: AddLinkProps) {
  return (
    <Link href="/rezepte/neu" aria-label={label} className={buttonClass(isQuiet ? "secondary" : "primary")}>
      <Plus className="size-5" aria-hidden="true" />
      {text}
    </Link>
  );
}
