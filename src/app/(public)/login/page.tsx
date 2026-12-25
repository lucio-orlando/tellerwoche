import { z } from "zod";
import { getI18n } from "@/server/i18n";
import { LoginForm } from "./login-form";

// Never from a cache, as it sets the session.
export const dynamic = "force-dynamic";

export const generateMetadata = async () => ({ title: (await getI18n()).t.login.title });

/** What was just completed, see `submit` in ../actions.ts. */
const query = z.object({ done: z.enum(["setup", "invitation", "reset"]).optional().catch(undefined) });

export default async function LoginPage({ searchParams }: { searchParams: Promise<unknown> }) {
  return <LoginForm done={query.parse(await searchParams).done} />;
}
