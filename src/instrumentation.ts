import { env } from "@/env";
import { quietLog } from "@/server/quiet-log";

/** Before Docker, which waits for 10 seconds, ends the app by force. */
const STOP_MS = 5_000;

/** Next.js calls this once, when the server starts. */
export async function register(): Promise<void> {
  // As a block, which the build leaves out for the Edge Runtime. With an early return, it warns of `process.once`.
  if (process.env.NODE_ENV === "production" && process.env.NEXT_RUNTIME === "nodejs") {
    quietLog(console);
    // Next.js finishes the requests that are under way, but then waits for silent connections too, which browsers
    // open in advance. Nothing is lost by ending here: every change is one transaction.
    process.once("SIGTERM", () => setTimeout(() => process.exit(0), STOP_MS).unref());
    if (env.TRUSTED_PROXIES.length === 0) {
      console.warn(
        "TRUSTED_PROXIES is not set, so the addresses of visitors are unknown and they all share the same attempt " +
          "limits. Behind a reverse proxy, set it to the addresses of that proxy, see .env.example.",
      );
    }
    if (env.SMTP_URL) {
      const { runMails } = await import("@/server/mail/loop");
      void runMails();
    }
  }
}
