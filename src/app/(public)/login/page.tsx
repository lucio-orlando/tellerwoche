import { getI18n } from "@/server/i18n";
import { LoginForm } from "./login-form";

// Never from a cache, as it sets the session.
export const dynamic = "force-dynamic";

export const generateMetadata = async () => ({ title: (await getI18n()).t.login.title });

export default function LoginPage() {
  return <LoginForm />;
}
