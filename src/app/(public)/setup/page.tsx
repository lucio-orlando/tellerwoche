import Link from "next/link";
import { getI18n } from "@/server/i18n";
import { isSetupOpen } from "@/server/accounts";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const { t } = await getI18n();
  return (
    <>
      <h1>{t.setup.title}</h1>
      {(await isSetupOpen()) ? (
        <SetupForm />
      ) : (
        <>
          <p>{t.errors.setupClosed}</p>
          <Link href="/login">{t.actions.toLogin}</Link>
        </>
      )}
    </>
  );
}
