import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The floating dev-tools button would otherwise be the first keyboard stop in development.
  devIndicators: false,
  // pdf-parse ships its own pdf.js worker; bundling it breaks worker resolution.
  serverExternalPackages: ["pdf-parse"],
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
