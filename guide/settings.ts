// Every setting of .env.example, as the guide explains it. A test fails if one is missing here.

type Setting = {
  name: string;
  /** Whether setup.sh fills it in, always or only on a server. */
  by?: "script" | "script on a server";
  /** Other words that people may search for. */
  words?: string;
  /** HTML. */
  text: string;
  /** What happens without it. */
  empty?: string;
  example?: string;
  /** A command that makes a value for it, in place of an example. */
  command?: string;
};
type Group = { id: string; title: string; text: string; settings: Setting[] };

const SECRET = "openssl rand -hex 32";

const GROUPS: Group[] = [
  {
    id: "needed", title: "Needed", text: "The script fills these in. Keep a copy of the whole file in your password manager.",
    settings: [
      {
        name: "APP_URL", by: "script", words: "change domain address url www", example: "https://essen.example.ch",
        text: "The address at which people open the app. It needs https, except on <code>localhost</code>, and has no path at the end. Forms work at exactly this address and at no other, not even with or without <code>www</code>.",
      },
      { name: "POSTGRES_PASSWORD", by: "script", command: SECRET, text: "The password of the database, in letters and digits. A new value here does not change the password of a database that exists already." },
      { name: "AUTH_SECRET", by: "script", command: SECRET, text: "Signs the sessions and protects the codes that a phone shows for signing in. Without it, none of them works after a restore. If you replace it later, put the old value into <code>AUTH_SECRET_PREVIOUS</code>, or nobody gets in with a code any more." },
      { name: "SETUP_TOKEN", by: "script", command: SECRET, text: "The setup code for the first account. You can delete the line once that account exists." },
    ],
  },
  {
    id: "reaching", title: "Reaching the app", text: 'For <a href="server.html">a server</a>. On your own computer, leave them as they are.',
    settings: [
      { name: "COMPOSE_PROFILES", by: "script on a server", example: "caddy", empty: "no Caddy, so something else leads visitors to the app", text: "Starts the included Caddy as well, which gets a certificate and takes care of https. It needs the ports 80 and 443." },
      {
        name: "TRUSTED_PROXIES", by: "script on a server", example: "172.16.0.0/12", empty: "all visitors share one limit",
        text: 'The addresses of the proxy in front of the app, separated by commas. Only with them can the app tell its visitors apart, and limit wrong passwords for each. With a proxy in Docker or on another machine, you enter it yourself. <a href="server.html#proxies">Which value fits</a>',
      },
      { name: "APP_PORT", by: "script", words: "port change", example: "3000", empty: "3000", text: "The port at which the app listens. On your own computer, change it in <code>APP_URL</code> as well, or every form is refused. On a server, tell your proxy or tunnel the new one." },
      { name: "APP_BIND", example: "127.0.0.1", empty: "127.0.0.1, only the server itself", text: "The address at which it listens. With any other than <code>127.0.0.1</code>, others can reach the app past the proxy." },
    ],
  },
  {
    id: "backups", title: "Backups", text: 'The app makes one every night at three. <a href="backups.html#backups">More about backups</a>',
    settings: [
      { name: "BACKUP_PUBLIC_KEY", by: "script on a server", example: "age1…", empty: "whoever gets hold of a backup can read it", text: 'Locks the backups. Only the private key in your password manager opens them, and the server never has that one. <a href="backups.html#key">How to make a key</a>' },
      { name: "BACKUP_DIR", example: "/mnt/disk/tellerwoche", empty: "<code>backups</code> in the folder of the app", text: "The folder for the backups. It must exist, and on Linux belong to user 1000." },
    ],
  },
  {
    id: "ai", title: "AI for recipes", text: "Reads recipes from difficult pages and translates them, for 2 US dollars a month at most. Everything else works without it.",
    settings: [
      { name: "ANTHROPIC_API_KEY", words: "claude ai key", example: "sk-ant-…", empty: "no AI, and you match the ingredients by hand", text: 'A key from Anthropic, best one that is only for this app and has a monthly limit of its own. <a href="#ai-key">How to get one</a>' },
      { name: "AI_MODEL", example: "claude-sonnet-5-6", empty: "<code>claude-haiku-5-5</code>", text: "Which model reads the recipes. <code>claude-sonnet-5-6</code> costs 20 times as much as Haiku, and <code>claude-opus-5-6</code> 40 times." },
      { name: "AI_MONTHLY_LIMIT_USD", words: "budget", example: "0.50", empty: "2, which is also the most", text: "What the AI may cost each month for everybody together, in US dollars. It can only be lowered, down to what one request can cost: 0.018 for Haiku, 0.36 for Sonnet and 0.72 for Opus." },
      { name: "AI_DAILY_REQUESTS", example: "10", empty: "30, which is also the most", text: "How many requests each person has a day. It can only be lowered." },
    ],
  },
  {
    id: "mail", title: "Alerts by email", text: 'About new sign-ins, changed passwords and missing backups. Set both or none. <a href="#alerts">What the mails say</a>',
    settings: [
      {
        name: "SMTP_URL", words: "mail email", example: "smtps://name:password@mail.example.ch", empty: "no mails",
        text: "Your mail server, with name and password: <code>smtps://</code> for port 465 or <code>smtp://</code> for port 587. Another port goes at the end, such as <code>:2525</code>. Special characters are written as in web addresses, such as <code>%40</code> for @ and <code>%24</code> for $.",
      },
      { name: "MAIL_FROM", example: "essen@example.ch", empty: "no mails", text: "The sender of the mails. The mail server has to accept it for this name." },
    ],
  },
  {
    id: "rare", title: "Rarely needed", text: "For a day on which something has to change.",
    settings: [
      { name: "AUTH_SECRET_PREVIOUS", empty: "nothing happens, unless you have replaced <code>AUTH_SECRET</code>. Then no code from a phone and no recovery code works any more", text: "The old <code>AUTH_SECRET</code> after you have replaced it. Keep it until everybody has signed in once and renewed their recovery codes. After a break-in, leave it empty." },
      { name: "APP_IMAGE", example: "ghcr.io/lucio-orlando/tellerwoche:latest", empty: "the newest version", text: 'Another version of the app, for example <a href="backups.html#older">an older one</a>.' },
    ],
  },
];

export const SETTINGS = GROUPS.flatMap(({ settings }) => settings);

/** A line to copy. Where it is too long for a phone, it may break after one of these characters. */
const line = (text: string) => `<div class="line"><code>${text.replace(/[=@]|(?<=\w)\/(?=\w)/g, "$&<wbr>")}</code><button type="button" class="pill" data-copy>Copy</button></div>`;

const row = ({ name, by, words, text, empty, example, command }: Setting) => `<li class="setting" id="${name}"><div>
<header><h3${words ? ` data-words="${words}"` : ""}><a href="#${name}">${name}</a></h3><span class="origin">${by ? `<span class="tag" data-day="4">Set by the ${by}</span>` : "Optional"}</span></header>
<p>${text}</p>${empty ? `\n<p class="empty">Left empty: ${empty}</p>` : ""}</div>
<div>${command ? `<p class="empty">Makes a new value</p>${line(command)}` : example ? line(`${name}=${example}`) : ""}</div></li>`;

/** The settings in groups, for the page about them. */
export const settingsRows = () =>
  GROUPS.map(({ id, title, text, settings }) => `<part id="${id}" title="${title}" note="${text.replaceAll('"', "'")}">\n<ul class="rows">\n${settings.map(row).join("\n")}\n</ul>\n</part>`).join("\n");
