/**
 * For when nobody waits for the answer of a server action any more. The router still would, and everything else after
 * it. Going to where we are takes the place of that. Not with `router.replace`, which asks the server for the page:
 * without a connection or a session, it would leave the page, and all that was typed.
 */
export const freeRouter = () => window.history.replaceState(null, "", location.href);
