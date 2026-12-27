import { createTransport } from "nodemailer";
import { APP_NAME } from "@/app-name";
import { env } from "@/env";

const SECOND_MS = 1000;

/** Hands one mail to the mail server in the settings. Throws if it does not take it. */
export async function sendMail({ to, subject, text }: { to: string; subject: string; text: string }): Promise<void> {
  const { SMTP_URL: server, MAIL_FROM: from } = env;
  if (!server || !from) throw new Error("SMTP_URL and MAIL_FROM are not set.");
  const transport = createTransport({
    host: server.host,
    port: server.port,
    secure: server.isEncrypted,
    // Otherwise somebody on the way could keep the connection open, and read the password.
    requireTLS: !server.isEncrypted && !server.mayBeOpen,
    tls: { minVersion: "TLSv1.2" },
    auth: server.account,
    // How the app introduces itself. Without it, that would be the name of the container.
    name: new URL(env.APP_URL).hostname,
    connectionTimeout: 15 * SECOND_MS,
    greetingTimeout: 15 * SECOND_MS,
    socketTimeout: 30 * SECOND_MS,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  await transport.sendMail({
    from: { name: APP_NAME, address: from },
    // As an object, so that nothing in it is read as a list.
    to: { name: "", address: to },
    subject,
    text,
    // Or an answering machine would write back.
    headers: { "Auto-Submitted": "auto-generated" },
  });
}

/** Why a mail server did not take a mail, for the log. Without addresses, which it likes to repeat. */
export function describeRefusal(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/[^\s<>"'(:]+@[^\s<>"'):]+/g, "…").replace(/\s+/g, " ").slice(0, 300);
}
