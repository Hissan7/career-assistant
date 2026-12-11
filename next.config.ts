import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The floating dev-tools button would otherwise be the first keyboard stop in development.
  devIndicators: false,
  // Stop next dev from (re)creating AGENTS.md.
  agentRules: false,
  // pdf-parse ships its own pdf.js worker and canvas; bundling them breaks resolution. libSQL has native parts.
  serverExternalPackages: ["pdf-parse", "@napi-rs/canvas", "@libsql/client", "@prisma/adapter-libsql"],
  // The sample CV and advert are read from disk at runtime, so ship them with the serverless function.
  outputFileTracingIncludes: { "/api/sample": ["./sample-data/*.txt"] },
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
