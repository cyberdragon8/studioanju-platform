import createMDX from "@next/mdx";
import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";
import { securityHeaders } from "./lib/net/security-headers";

const nextConfig: NextConfig = {
  // The development badge sits bottom right, clear of the account menu at the foot of the side menu.
  devIndicators: { position: "bottom-right" },
  cacheComponents: true,
  // These run as plain Node packages on the server.
  serverExternalPackages: ["@react-pdf/renderer", "mammoth", "undici", "exceljs"],
  partialPrefetching: true,
  experimental: {
    // A screen visited in the last 30 seconds opens again from the browser's copy, with no wait. Actions that call
    // updateTag or revalidatePath clear these copies, and router.refresh() redraws the screen it is on.
    staleTimes: { dynamic: 30 },
  },
  poweredByHeader: false,
  // The assistant reads help articles as text so it can quote their steps, and indexes them for search.
  outputFileTracingIncludes: {
    "/api/ask": ["./content/help/*.mdx"],
    "/api/cron/knowledge": ["./content/help/*.mdx"],
    "/settings/assistant": ["./content/help/*.mdx"],
    "/.well-known/workflow/v1/step": ["./content/help/*.mdx"],
  },
  // The Web Clipper moved from the account menu to the catalogue, where clipped products land.
  async redirects() {
    return [{ source: "/settings/clipper", destination: "/catalogue/clipper", permanent: true }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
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

// Plugin names are strings so Turbopack can load them.
const withMDX = createMDX({ options: { remarkPlugins: ["remark-gfm"] } });

// withWorkflow enables durable background jobs (the "use workflow" and "use step" directives).
export default withWorkflow(withMDX(nextConfig));
