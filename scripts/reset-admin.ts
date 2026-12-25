// Prints a password reset link for an administrator. Run it on the server:
//   docker compose exec app node reset-admin.mjs <email> [--disable-two-factor]
// The flag also turns two-factor login off and ends all sessions, for a lost phone without recovery codes.
import { createAdminResetLink } from "@/server/access-tokens";
import { describeError, NotFoundError } from "@/server/errors";

const FLAG = "--disable-two-factor";
const args = process.argv.slice(2);
const [email, ...unexpected] = args.filter((arg) => arg !== FLAG);
if (!email || email.startsWith("-") || unexpected.length > 0) {
  console.error(`Usage: node reset-admin.mjs <email> [${FLAG}]`);
  process.exit(1);
}

try {
  const { url } = await createAdminResetLink(email, { disableTwoFactor: args.includes(FLAG) });
  console.log(`This link sets a new password. It works once, within 24 hours:\n${url}`);
  process.exit(0); // The database connection would keep the process alive.
} catch (error) {
  console.error(error instanceof NotFoundError ? "No administrator has this email address." : describeError(error));
  process.exit(1);
}
