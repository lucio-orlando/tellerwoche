import type { NextConfig } from "next";

// The addresses of these pages contain a secret that no other website may learn.
const noReferrer = [{ key: "Referrer-Policy", value: "no-referrer" }];

// The camera is for scanning, and only on our own pages. The app needs none of the others, so not even a
// mistake or a foreign script in it could ask for them.
const UNUSED = [
  "microphone", "geolocation", "display-capture", "accelerometer", "gyroscope", "magnetometer",
  "usb", "serial", "hid", "bluetooth", "midi", "payment",
];
const permissions = ["camera=(self)", ...UNUSED.map((feature) => `${feature}=()`)].join(", ");

// For pages, routes, static files and their errors. Two kinds of answers go out before Next.js looks at this,
// both plain text: redirects such as /login/ to /login, and the error 500 for a malformed address below a
// folder in brackets, such as /einladung/%E0%A4%A. HSTS is missing here on purpose: it applies to the whole
// host name, so whoever runs the reverse proxy decides, see guide/pages/server.html.
const everywhere = [
  // For what is no page. Pages get a policy of their own from src/proxy.ts, which takes the place of this one.
  // If that were ever missing, the page would not work, but it would not be unprotected either.
  { key: "Content-Security-Policy", value: "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Not "no-referrer", with which browsers hide the origin of a form that is sent without JavaScript. The
  // proxy would then take it for a foreign one.
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  // For browsers that do not know `frame-ancestors`.
  { key: "X-Frame-Options", value: "DENY" },
  // Nobody should find the planner of a household with a search engine.
  { key: "X-Robots-Tag", value: "noindex" },
  { key: "Permissions-Policy", value: permissions },
];

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Or `next dev` writes an AGENTS.md into the repository.
  agentRules: false,
  // Closes /_next/image, where strangers could have pictures converted. The app does that itself.
  images: { unoptimized: true },
  // A native module, which cannot be bundled.
  serverExternalPackages: ["@node-rs/argon2"],
  // A program that src/server/import/images.ts starts. No import leads to it or to what it needs.
  outputFileTracingIncludes: {
    "/*": [
      "src/server/import/convert-image.ts",
      "node_modules/sharp/**",
      "node_modules/@img/**",
      "node_modules/detect-libc/**",
      "node_modules/semver/**",
    ],
  },
  // In development, Next.js would print the arguments of server actions, including passwords.
  logging: { serverFunctions: false },
  headers: async () => [
    { source: "/:path*", headers: everywhere },
    { source: "/einladung/:token", headers: noReferrer },
    { source: "/passwort/:token", headers: noReferrer },
  ],
};

export default config;
