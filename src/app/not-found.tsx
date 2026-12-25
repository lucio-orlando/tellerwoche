import Link from "next/link";
import { t } from "@/messages/de-CH";

export default function NotFound() {
  return (
    <main className="narrow">
      <h1>{t.notFound.title}</h1>
      <p>{t.notFound.text}</p>
      <Link href="/">{t.notFound.home}</Link>
    </main>
  );
}
