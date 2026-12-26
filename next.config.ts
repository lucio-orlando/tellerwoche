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
    { source: "/:path*", headers: [{ key: "Permissions-Policy", value: permissions }] },
    { source: "/einladung/:token", headers: noReferrer },
    { source: "/passwort/:token", headers: noReferrer },
  ],
};

export default config;
