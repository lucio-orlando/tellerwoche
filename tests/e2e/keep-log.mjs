// Loaded into the built app by full-week.spec.ts, before anything else. Writes what the app says into a file as well,
// where the test can look at it while the app runs.
import { appendFileSync } from "node:fs";

for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream);
  stream.write = (part, ...rest) => {
    appendFileSync(process.env.KEPT_LOG, part);
    return write(part, ...rest);
  };
}
