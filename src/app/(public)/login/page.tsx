import { LoginForm } from "./login-form";

// Never from a cache, as it sets the session.
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return <LoginForm />;
}
