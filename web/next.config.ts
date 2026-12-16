import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Avatar uploads go through a server action and may be up to 2 MB.
    serverActions: { bodySizeLimit: "3mb" },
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
