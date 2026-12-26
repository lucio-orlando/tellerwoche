/**
 * Why nothing can be scanned. "refused": nobody allowed the camera. "dark": it is on, but gives no picture.
 * "insecure": browsers lend the camera only to pages with encryption. "notLoaded": the download of the
 * reader failed. "broken": something that should never happen.
 */
export type Problem = "refused" | "missing" | "busy" | "insecure" | "dark" | "notLoaded" | "broken";

export class ScannerError extends Error {
  constructor(readonly problem: Problem) {
    super(`Cannot scan: ${problem}`);
  }
}
