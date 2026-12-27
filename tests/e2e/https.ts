import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Answers at `url` with what the app at `target` says, as a reverse proxy does. Its certificate is worth nothing. Returns how to stop it. */
export async function startHttps(url: string, target: string) {
  const folder = mkdtempSync(join(tmpdir(), "tellerwoche-tls-"));
  const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
  try {
    const name = ["-days", "1", "-subj", "/CN=localhost"];
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, ...name], { stdio: "ignore" });
    const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (incoming, response) => {
      const { url: path, method, headers } = incoming;
      const outgoing = request(new URL(path!, target), { method, headers }, (answer) => {
        response.writeHead(answer.statusCode!, answer.headers);
        answer.pipe(response);
      });
      outgoing.on("error", () => response.destroy());
      response.on("close", () => outgoing.destroy());
      incoming.pipe(outgoing);
    });
    const { hostname, port } = new URL(url);
    server.listen(Number(port), hostname);
    await once(server, "listening");
    return async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    };
  } finally {
    rmSync(folder, { recursive: true });
  }
}
