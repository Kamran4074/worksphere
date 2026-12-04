import type { NextConfig } from "next";

// Where the Express API runs. Server-side only — the browser never sees this URL.
const apiUrl = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  // Every page here is per-user and dynamic, so Cache Components is left off to keep rendering simple.
  poweredByHeader: false,
  output: "standalone", // small production server bundle, used by the Docker image (A09)

  // Same-origin API: the browser calls /api/v1/..., Next.js forwards it to Express.
  // Auth cookies stay first-party and no CORS setup is needed.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }];
  },

  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
