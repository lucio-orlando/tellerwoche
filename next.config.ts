import type { NextConfig } from "next";

// The addresses of these pages contain a secret that no other website may learn.
const noReferrer = [{ key: "Referrer-Policy", value: "no-referrer" }];

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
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
    { source: "/einladung/:token", headers: noReferrer },
    { source: "/passwort/:token", headers: noReferrer },
  ],
};

export default config;
