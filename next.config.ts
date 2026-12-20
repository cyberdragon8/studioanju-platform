import createMDX from "@next/mdx";
import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

// Sent with every response. The content policy allows what the app uses and nothing else: its own files,
// pictures it serves or previews from supplier and inspiration sites, file uploads to storage, and
// Vercel's analytics. Inline scripts are needed by Next.js itself.
const contentPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com" + (process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data: https://vercel.com https://*.vercel-insights.com https://*.blob.vercel-storage.com" + (process.env.NODE_ENV === "production" ? "" : " ws:"),
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentPolicy },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  // The development badge sits bottom right, clear of the account menu at the foot of the side menu.
  devIndicators: { position: "bottom-right" },
  cacheComponents: true,
  // These run as plain Node packages on the server.
  serverExternalPackages: ["@react-pdf/renderer", "mammoth", "undici", "exceljs"],
  partialPrefetching: true,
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
