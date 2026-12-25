import Link from "next/link";
import { getI18n } from "@/server/i18n";

export default async function NotFound() {
  const { t } = await getI18n();
  return (
    <main className="narrow">
      <h1>{t.notFound.title}</h1>
      <p>{t.notFound.text}</p>
      <Link href="/">{t.notFound.home}</Link>
    </main>
  );
}
