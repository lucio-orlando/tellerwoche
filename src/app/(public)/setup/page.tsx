import Link from "next/link";
import { t } from "@/messages/de-CH";
import { isSetupOpen } from "@/server/accounts";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  return (
    <>
      <h1>{t.setup.title}</h1>
      {(await isSetupOpen()) ? (
        <SetupForm />
      ) : (
        <>
          <p>{t.setup.closed}</p>
          <Link href="/login">{t.toLogin}</Link>
        </>
      )}
    </>
  );
}
