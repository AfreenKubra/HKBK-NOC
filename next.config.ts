import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Condonation documents are capped at 2 MB; leave room for the form around them.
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
