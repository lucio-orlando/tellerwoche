import { createServer, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

export type Received = { from: string; to: string; headers: Record<string, string>; subject: string; text: string };

/** What the app has to say to it. With a character that has to be written in another way in an address. */
export const MAIL_PASSWORD = "secret#word";

/** A mail server on this computer that keeps what it gets, so that no test ever sends a mail to anybody. */
export async function openMailbox() {
  const mails: Received[] = [];
  const state = { refusal: "" };
  const server = createServer((socket) => talk(socket, mails, state));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    url: `smtp://sender:${encodeURIComponent(MAIL_PASSWORD)}@127.0.0.1:${port}`,
    mails,
    /** What it says to every further mail, such as "550 No". Empty means that it takes them again. */
    refuse: (answer: string) => void (state.refusal = answer),
    /** Everything that came in since the last call. */
    empty: () => mails.splice(0),
    close: () => new Promise((done) => server.close(done)),
  };
}

function talk(socket: Socket, mails: Received[], state: { refusal: string }) {
  let input = "";
  let isData = false;
  let from = "";
  let to = "";
  const say = (line: string) => socket.write(`${line}\r\n`);
  const answer = (line: string) => {
    const [verb = ""] = line.toUpperCase().split(/[ :]/);
    if (verb === "EHLO") return say("250-localhost\r\n250 AUTH PLAIN");
    if (verb === "AUTH") {
      const [, user, password] = Buffer.from(line.split(" ")[2] ?? "", "base64").toString().split("\0");
      return say(user === "sender" && password === MAIL_PASSWORD ? "235 Welcome" : "535 Wrong password");
    }
    if (verb === "MAIL") from = addressIn(line);
    if (verb === "RCPT") {
      to = addressIn(line);
      if (state.refusal) return say(state.refusal);
    }
    if (verb === "DATA") {
      isData = true;
      return say("354 Go on");
    }
    if (verb === "QUIT") return socket.end("221 Bye\r\n");
    if (verb === "STARTTLS") return say("502 Not here");
    say("250 OK");
  };
  socket.on("error", () => {});
  socket.on("data", (chunk) => {
    input += chunk.toString("latin1");
    for (;;) {
      const mark = isData ? "\r\n.\r\n" : "\r\n";
      const end = input.indexOf(mark);
      if (end < 0) return;
      const part = input.slice(0, end);
      input = input.slice(end + mark.length);
      if (!isData) {
        answer(part);
        continue;
      }
      isData = false;
      mails.push({ from, to, ...read(part) });
      say("250 Taken");
    }
  });
  say("220 localhost");
}

const addressIn = (line: string) => /<(.*?)>/.exec(line)?.[1] ?? "";

function read(raw: string): Omit<Received, "from" | "to"> {
  const [head = "", ...rest] = raw.split("\r\n\r\n");
  const lines = head.replace(/\r\n[ \t]+/g, " ").split("\r\n");
  const headers = Object.fromEntries(
    lines.map((line) => [line.slice(0, line.indexOf(":")).toLowerCase(), line.slice(line.indexOf(":") + 1).trim()]),
  );
  const body = rest.join("\r\n\r\n");
  const decode = { "quoted-printable": fromQuoted, base64: (text: string) => Buffer.from(text, "base64").toString() };
  const text = decode[headers["content-transfer-encoding"] as keyof typeof decode]?.(body) ?? body;
  return { headers, subject: readSubject(headers.subject ?? ""), text: text.replaceAll("\r\n", "\n").trimEnd() };
}

const fromQuoted = (text: string) =>
  Buffer.from(
    text.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))),
    "latin1",
  ).toString();

const readSubject = (written: string) =>
  written.replace(/\?=\s+=\?/g, "?==?").replace(/=\?UTF-8\?([QB])\?(.*?)\?=/gi, (_, kind: string, text: string) =>
    kind.toUpperCase() === "B" ? Buffer.from(text, "base64").toString() : fromQuoted(text.replaceAll("_", " ")),
  );
