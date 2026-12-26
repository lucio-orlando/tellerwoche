import { env } from "@/env";
import { quietLog } from "@/server/quiet-log";

/** Next.js calls this once, when the server starts. */
export function register(): void {
  if (process.env.NODE_ENV !== "production" || process.env.NEXT_RUNTIME !== "nodejs") return;
  quietLog(console);
  if (env.TRUSTED_PROXIES.length === 0) {
    console.warn(
      "TRUSTED_PROXIES is not set, so the addresses of visitors are unknown and they all share the same attempt " +
        "limits. Behind a reverse proxy, set it to the addresses of that proxy, see .env.example.",
    );
  }
}
