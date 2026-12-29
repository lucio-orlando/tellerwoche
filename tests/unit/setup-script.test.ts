import { spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

const PUBLIC_KEY = `age1${"q".repeat(58)}`;
const PRIVATE_KEY = "AGE-SECRET-KEY-1TEST";

/** Stands in for Docker: writes down what it is asked for, and answers as the variables of a test say. */
const DOCKER = `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"$DOCKER_LOG"
case $* in
  "version "*) [[ -z \${NO_DOCKER:-} ]] || { echo "permission denied" >&2; exit 1; }; echo "\${ENGINE:-28.0.0}" ;;
  "compose version "*) echo "\${COMPOSE:-v2.33.1-desktop.1}" ;;
  "volume inspect tellerwoche_db") [[ \${OLD_DATABASE:-} ]] ;;
  *"config --images"*) printf 'the-image\\nthe-image\\npostgres:17@sha256:00\\n' ;;
  *" pull "*) [[ -z \${NO_IMAGE:-} ]] ;;
  *age-keygen*) [[ -z \${NO_KEY:-} ]] || exit 1; printf '# created: now\\n# public key: ${PUBLIC_KEY}\\n${PRIVATE_KEY}\\n' ;;
  *"test -w /backups"*) [[ -z \${FOLDER_OF_ANOTHER:-} ]] ;;
  *" up "*) [[ -z \${FAILS_TO_START:-} ]] ;;
esac
`;

let folder: string;

beforeEach(() => {
  // The space is on purpose.
  folder = mkdtempSync(join(tmpdir(), "tellerwoche setup-"));
  copyFileSync("setup.sh", join(folder, "setup.sh"));
  // Not the usual port, as something may run there on the computer of whoever runs the tests.
  writeFileSync(join(folder, ".env.example"), readFileSync(".env.example", "utf8").replace(/^APP_PORT=.*/m, "APP_PORT=34567"));
  mkdirSync(join(folder, "bin"));
  writeFileSync(join(folder, "bin/docker"), DOCKER);
  chmodSync(join(folder, "bin/docker"), 0o755);
});

afterEach(() => rmSync(folder, { recursive: true }));

/** Runs the script with these answers, one per question. */
async function setUp(answers: string[], variables: Record<string, string> = {}) {
  const log = join(folder, "docker.log");
  writeFileSync(log, "");
  const script = spawn("bash", ["setup.sh"], {
    cwd: folder,
    env: { NODE_ENV: "test", PATH: `${join(folder, "bin")}:/usr/bin:/bin`, DOCKER_LOG: log, ...variables },
  });
  let said = "";
  script.stdout.on("data", (text) => (said += text));
  script.stderr.on("data", (text) => (said += text));
  script.stdin.on("error", () => {});
  script.stdin.end(answers.map((answer) => `${answer}\n`).join(""));
  const code = await new Promise((resolve) => script.on("close", resolve));
  return { code, said, docker: readFileSync(log, "utf8") };
}

const settings = () =>
  Object.fromEntries(
    readFileSync(join(folder, ".env"), "utf8")
      .split("\n")
      .filter((line) => /^\w+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );

const modeOf = (name: string) => (statSync(join(folder, name)).mode & 0o777).toString(8);

describe("on this computer", () => {
  test("one answer is enough to start", async () => {
    const { code, said, docker } = await setUp(["1"]);
    expect(said).toContain("http://localhost:34567/setup");
    expect(code).toBe(0);
    const { POSTGRES_PASSWORD, AUTH_SECRET, SETUP_TOKEN, ...others } = settings();
    for (const secret of [POSTGRES_PASSWORD, AUTH_SECRET, SETUP_TOKEN]) expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set([POSTGRES_PASSWORD, AUTH_SECRET, SETUP_TOKEN]).size).toBe(3);
    expect(others).toMatchObject({
      APP_URL: "http://localhost:34567",
      APP_PORT: "34567",
      APP_BIND: "127.0.0.1",
      TRUSTED_PROXIES: "",
      COMPOSE_PROFILES: "",
      BACKUP_PUBLIC_KEY: "",
    });
    expect(said).toContain(SETUP_TOKEN);
    expect(said).not.toContain(POSTGRES_PASSWORD);
    expect(said).not.toContain(AUTH_SECRET);
    expect(docker).toContain("compose up --detach --wait");
  });

  test("nobody else can read the settings or the backups", async () => {
    await setUp(["1"]);
    expect(modeOf(".env")).toBe("600");
    expect(modeOf("backups")).toBe("700");
  });

  test("the explanations of all settings stay in .env", async () => {
    await setUp(["1"]);
    const comments = (name: string) => readFileSync(join(folder, name), "utf8").split("\n").filter((line) => line.startsWith("#"));
    expect(comments(".env")).toEqual(comments(".env.example"));
  });

  test("a port that is taken is left alone", async () => {
    const other = createServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => other.once("listening", resolve));
    const { port } = other.address() as AddressInfo;
    const example = join(folder, ".env.example");
    writeFileSync(example, readFileSync(example, "utf8").replace(/^APP_PORT=.*/m, `APP_PORT=${port}`));
    await setUp(["1"]);
    other.close();
    const { APP_PORT, APP_URL } = settings();
    expect(Number(APP_PORT)).toBeGreaterThan(port);
    expect(APP_URL).toBe(`http://localhost:${APP_PORT}`);
  });

  test("an answer that is none of the choices is asked for again", async () => {
    const { code } = await setUp(["", "3", "1"]);
    expect(code).toBe(0);
    expect(settings().APP_URL).toContain("localhost");
  });
});

describe("on a server", () => {
  test("with the included Caddy", async () => {
    const { code, said } = await setUp(["2", "https://Essen.Example.ch/", "1", "saved"]);
    expect(code).toBe(0);
    expect(settings()).toMatchObject({
      APP_URL: "https://essen.example.ch",
      TRUSTED_PROXIES: "172.16.0.0/12",
      COMPOSE_PROFILES: "caddy",
      BACKUP_PUBLIC_KEY: PUBLIC_KEY,
    });
    expect(said).toContain("https://essen.example.ch/setup");
    expect(said).toContain("docker compose logs caddy");
  });

  test("behind a proxy or tunnel on the same server", async () => {
    const { said } = await setUp(["2", "essen.example.ch", "2", "saved"]);
    expect(settings()).toMatchObject({ APP_URL: "https://essen.example.ch", TRUSTED_PROXIES: "127.0.0.1", COMPOSE_PROFILES: "" });
    expect(said).toContain("http://127.0.0.1:34567");
  });

  test("reached in another way, which the guide explains", async () => {
    const { said } = await setUp(["2", "essen.example.ch", "3", "saved"]);
    expect(settings()).toMatchObject({ TRUSTED_PROXIES: "", COMPOSE_PROFILES: "" });
    expect(said).toContain('https://lucio-orlando.github.io/tellerwoche/server.html#steps');
  });

  test("an address that cannot work is asked for again", async () => {
    const wrong = ["", "http://essen.example.ch", "essen.example.ch/app", "192.168.1.20", "localhost", "essen.example.ch:8443", "-a.example.ch", "a b.ch"];
    const { code } = await setUp(["2", ...wrong, "essen.example.ch", "2", "saved"]);
    expect(code).toBe(0);
    expect(settings().APP_URL).toBe("https://essen.example.ch");
  });

  test("the private key for the backups is shown once and kept nowhere", async () => {
    const { said, docker } = await setUp(["2", "essen.example.ch", "2", "yes", "saved"]);
    expect(said.split(PRIVATE_KEY)).toHaveLength(2);
    expect(docker).toMatch(/run --rm --log-driver none --network none the-image age-keygen/);
    expect(docker).not.toContain(PRIVATE_KEY);
    for (const name of readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile())) {
      expect(readFileSync(join(folder, name.name), "utf8")).not.toContain(PRIVATE_KEY);
    }
  });

  test("backups without a key are possible, and said to be readable", async () => {
    const { code, said } = await setUp(["2", "essen.example.ch", "2", "skip"]);
    expect(code).toBe(0);
    expect(settings().BACKUP_PUBLIC_KEY).toBe("");
    expect(said).toContain("everybody who gets hold of a backup can read it");
  });
});

describe("what is there already", () => {
  test("an .env is never changed, and only what is missing is done", async () => {
    const mine = "POSTGRES_PASSWORD=mine\nAPP_URL=https://mine.example.ch\nSETUP_TOKEN=secret-setup-token\n";
    writeFileSync(join(folder, ".env"), mine);
    const { code, said, docker } = await setUp([], { OLD_DATABASE: "yes" });
    expect(code).toBe(0);
    expect(readFileSync(join(folder, ".env"), "utf8")).toBe(mine);
    expect(modeOf("backups")).toBe("700");
    expect(docker).toContain("compose up --detach --wait");
    expect(said).toContain("https://mine.example.ch");
    expect(said).not.toContain("secret-setup-token");
  });

  test("a copy of .env.example that nobody has filled in is as good as none", async () => {
    copyFileSync(join(folder, ".env.example"), join(folder, ".env"));
    expect((await setUp(["1"])).code).toBe(0);
    expect(settings().AUTH_SECRET).toMatch(/^[0-9a-f]{64}$/);
  });

  test("a database without its .env is not started with a new password", async () => {
    const { code, said, docker } = await setUp(["1"], { OLD_DATABASE: "yes" });
    expect(code).toBe(1);
    expect(said).toContain("tellerwoche_db");
    expect(existsSync(join(folder, ".env"))).toBe(false);
    expect(docker).not.toContain(" up ");
  });

  test("a folder of somebody else is given to the user of the app", async () => {
    const { docker } = await setUp(["1"], { FOLDER_OF_ANOTHER: "yes" });
    expect(docker).toContain("--user 0 --cap-add CHOWN backup chown node:node /backups");
  });

  test("another folder for backups is never created or given away", async () => {
    writeFileSync(join(folder, ".env"), "POSTGRES_PASSWORD=mine\nAPP_URL=https://mine.example.ch\nBACKUP_DIR=/mnt/disk\n");
    const { code, said, docker } = await setUp([], { FOLDER_OF_ANOTHER: "yes" });
    expect(code).toBe(1);
    expect(said).toContain("/mnt/disk");
    expect(docker).not.toContain("chown");
    expect(existsSync(join(folder, "backups"))).toBe(false);
  });
});

describe("what can go wrong", () => {
  test("without a ready-made image, the app is built", async () => {
    const { code, docker } = await setUp(["1"], { NO_IMAGE: "yes" });
    expect(code).toBe(0);
    expect(docker).toMatch(/compose .*build app/);
  });

  test("with one, nothing is built", async () => {
    expect((await setUp(["1"])).docker).not.toContain("build");
  });

  test.each([
    ["Docker does not answer", { NO_DOCKER: "yes" }, "permission denied"],
    ["Docker is too old", { ENGINE: "26.1.5+dfsg1" }, "26.1.5"],
    ["Compose is too old", { COMPOSE: "2.26.1-4" }, "2.26.1"],
  ])("%s", async (_, variables, reason) => {
    const { code, said } = await setUp(["1"], variables);
    expect(code).toBe(1);
    expect(said).toContain(reason);
    expect(existsSync(join(folder, ".env"))).toBe(false);
  });

  test("a key that cannot be created is no reason to go on without one", async () => {
    const { code, said } = await setUp(["2", "essen.example.ch", "2", "saved"], { NO_KEY: "yes" });
    expect(code).toBe(1);
    expect(said).toContain("No key for the backups could be created");
    expect(existsSync(join(folder, ".env"))).toBe(false);
  });

  test("stopped in the middle, it leaves nothing behind", async () => {
    const { code } = await setUp(["2", "essen.example.ch", "2"]);
    expect(code).toBe(1);
    expect(readdirSync(folder).sort()).toEqual([".env.example", "bin", "docker.log", "setup.sh"]);
  });

  test("an app that does not start says where the reason is", async () => {
    const { code, said } = await setUp(["1"], { FAILS_TO_START: "yes" });
    expect(code).toBe(1);
    expect(said).toContain("docker compose logs");
    // The next attempt goes on with the same settings.
    expect(existsSync(join(folder, ".env"))).toBe(true);
  });
});
