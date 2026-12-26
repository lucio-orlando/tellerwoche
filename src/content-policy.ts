/**
 * What the browser allows a page: scripts that carry the nonce of this one answer and what they load, and
 * otherwise only files of the app. So text that gets into a page by mistake can neither run nor send anything.
 */
export function contentPolicy(nonce: string): string {
  // The build puts the value in, so the other case is not even part of the app that people use.
  const isDevelopment = process.env.NODE_ENV === "development";
  return [
    "default-src 'none'",
    // WebAssembly is for the scanner. React evaluates code in development, for better error messages.
    `script-src 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${isDevelopment ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${isDevelopment ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self'",
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    // Without a line of its own, the rule for scripts would apply.
    "worker-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
