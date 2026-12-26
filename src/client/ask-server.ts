/**
 * Asks our own server. Any answer can bring the cookies of a renewed session, without which this device would be
 * signed out later. So such a request is never aborted, also if nobody needs its answer any more: whoever has asked
 * ignores it then. It also goes on after the page is closed: whoever does that right after a tap has still made it.
 */
export const askServer = (path: string, request?: Omit<RequestInit, "signal" | "keepalive">): Promise<Response> =>
  fetch(path, { ...request, keepalive: true });

/** Whether the server can be reached and still knows who is asking. */
export const isSignedIn = (): Promise<boolean> => askServer("/api/session").then(({ ok }) => ok, () => false);
