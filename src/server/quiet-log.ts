// Next.js writes up to 3 kB for every request that it cannot read. The log only keeps the newest lines, so strangers
// could push all others out of it.

const HOUR_MS = 60 * 60 * 1000;
/** Of errors that nobody knows here. Some of them can be caused by a request as well. */
const MAX_TIMES = 5;
/** Long enough to tell errors apart. */
const MAX_LENGTH = 200;
/** Whoever finds a way to cause ever new errors fills neither the log nor the memory. */
const MAX_KINDS = 50;
/** After so many kinds, each further error only gets a short line, and after so many of those, none. */
const MAX_FURTHER = 200;
const FURTHER = "further";

/** What can be wrong with a request, by the beginning of what Next.js says, and what the log says instead. */
const REFUSALS: [RegExp, string][] = [
  [/^(Body|Request body) exceeded /, "A request was too large. It was refused, or cut off at 10 MB."],
  [
    /^`(x-forwarded-)?host` header with value |^`x-forwarded-host` or `host` headers are not provided/,
    "Refused a form because its host is not that of the page. If no form works, the reverse proxy does not pass on the original Host header.",
  ],
  [
    /^Failed to find Server Action|^The Server Reference ID /,
    "Refused a form that this version of the app does not know. Pages from before an update have to be loaded again.",
  ],
  [
    /^(Unexpected end of form|Multipart: |Malformed part header|Failed to parse body as FormData|BigInt is too large|Invalid (forward )?reference|Referenced Blob is not |Invalid Server Actions? request|Server Action arguments list is too long|aborted$)/,
    "Refused a request that was broken, or whose connection was cut.",
  ],
];
const BROKEN = REFUSALS.at(-1)![1];

/** Replaces the errors about requests by a short line an hour for each kind, and limits how often all others are written. */
export function quietLog(target: Pick<Console, "error" | "warn">): void {
  const refusals = hourlyCount();
  // Apart, so that nobody can use up what the errors of the app itself need.
  const ofRequests = hourlyCount();
  const ofApp = hourlyCount();
  for (const level of ["error", "warn"] as const) {
    const write = target[level].bind(target);
    target[level] = (...parts: unknown[]) => {
      const refusal = refusalIn(parts);
      const error = parts.find((part) => part instanceof Error);
      if (refusal) {
        if (refusals.count(refusal) === 1) write(refusal);
      } else if (error) {
        writeError(write, parts, error, isThrownByNext(error) ? ofRequests : ofApp);
      } else {
        write(...parts);
      }
    };
  }
}

function writeError(write: (...parts: unknown[]) => void, parts: unknown[], error: Error, { count, isFull }: HourlyCount): void {
  const kind = `${error.name}: ${error.message}`.slice(0, MAX_LENGTH);
  if (!isFull(kind)) {
    const seen = count(kind);
    if (seen <= MAX_TIMES) write(...parts);
    if (seen === MAX_TIMES) write("If the last error happens again, it is not written any more within this hour.");
    return;
  }
  const seen = count(FURTHER);
  if (seen <= MAX_FURTHER) write(`Another error: ${kind.replace(/\s+/g, " ")}`);
  if (seen === MAX_FURTHER) write("There are too many different errors. Further ones of this sort are not written within this hour.");
}

type HourlyCount = ReturnType<typeof hourlyCount>;

function hourlyCount() {
  let since = 0;
  const times = new Map<string, number>();
  const startAnew = () => {
    if (Date.now() - since < HOUR_MS) return;
    since = Date.now();
    times.clear();
  };
  return {
    count(kind: string): number {
      startAnew();
      const next = (times.get(kind) ?? 0) + 1;
      times.set(kind, next);
      return next;
    },
    /** Whether this would be one kind too many. */
    isFull(kind: string): boolean {
      startAnew();
      return !times.has(kind) && times.size >= MAX_KINDS;
    },
  };
}

/** Strangers can cause these with what they send. An error of the app begins in its own files, also one of the database. */
function isThrownByNext({ stack = "" }: Error): boolean {
  const place = stack.split("\n").find((line) => /^\s+at .*\//.test(line) && !line.includes("(node:"));
  return place !== undefined && place.includes("/node_modules/next/dist/");
}

function refusalIn(parts: unknown[]): string | undefined {
  const error = parts.find((part) => part instanceof Error);
  // Next.js puts this sign before what it writes.
  const text = error ? error.message : parts.find((part) => typeof part === "string" && part !== "⨯");
  if (typeof text !== "string") return undefined;
  // Whatever is sent as arguments goes through JSON.parse and then through React.
  if (error instanceof SyntaxError && /JSON| to a BigInt$/.test(text)) return BROKEN;
  if (error?.message === "Connection closed." && error.stack?.includes("decodeReply")) return BROKEN;
  return REFUSALS.find(([beginning]) => beginning.test(text))?.[1];
}
