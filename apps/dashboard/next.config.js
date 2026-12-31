const path = require("node:path");
const distDirFromEnv = process.env.NEXT_DIST_DIR?.trim();

/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  distDir: distDirFromEnv || undefined,
  allowedDevOrigins: ["127.0.0.1"],
  env: {
    // Show the action buttons when the server is allowed to perform actions (lib/apiProxy.ts).
    NEXT_PUBLIC_CODEFLOW_OPERATOR_ROLE:
      process.env.NEXT_PUBLIC_CODEFLOW_OPERATOR_ROLE || process.env.CODEFLOW_DASHBOARD_OPERATOR_ROLE || "",
  },
  experimental: {
    externalDir: true,
  },
  turbopack: {
    root: path.join(__dirname, "../.."),
  },
};
