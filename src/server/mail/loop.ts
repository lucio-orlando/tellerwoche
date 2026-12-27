import { setTimeout } from "node:timers/promises";
import { alertAboutMissingBackup } from "./missing-backup";
import { sendDueMails } from "./outbox";

const SECOND_MS = 1000;
const HOUR_MS = 60 * 60 * SECOND_MS;

/** Looks for mails as long as the app runs. A command on the server leaves its mails here as well, see reset-admin.ts. */
export async function runMails(): Promise<never> {
  // After a longer break, the backup service first gets the time to make the backup that is due.
  let nextCheck = performance.now() + HOUR_MS;
  for (;;) {
    try {
      if (performance.now() >= nextCheck) {
        nextCheck = performance.now() + HOUR_MS;
        await alertAboutMissingBackup();
      }
      await sendDueMails();
    } catch (error) {
      // As an object, of which src/server/quiet-log.ts only writes a few an hour.
      console.error("The mails have to wait:", error);
    }
    await setTimeout(10 * SECOND_MS, undefined, { ref: false });
  }
}
