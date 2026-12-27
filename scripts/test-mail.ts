// Sends a mail to try out SMTP_URL and MAIL_FROM. Run it on the server:
//   docker compose exec app node test-mail.mjs <email>
import { APP_NAME } from "@/app-name";
import { describeError } from "@/server/errors";
import { sendMail } from "@/server/mail/send";

const [to, ...unexpected] = process.argv.slice(2);
if (!to || to.startsWith("-") || unexpected.length > 0) {
  console.error("Usage: node test-mail.mjs <email>");
  process.exit(1);
}

try {
  await sendMail({ to, subject: `${APP_NAME}: test`, text: `Mails from your ${APP_NAME} arrive.` });
  console.log("The mail server has taken the mail. If it does not arrive, look into the spam folder.");
} catch (error) {
  console.error("The mail could not be sent:", describeError(error));
  process.exit(1);
}
