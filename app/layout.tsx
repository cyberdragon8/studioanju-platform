import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Instrument_Serif } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SHARE_DEFAULTS, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, TITLE_TEMPLATE, siteUrl } from "@/lib/metadata";
import "./globals.css";

// A crisp editorial serif for headings and a clean grotesk for everything you read and tap.
const display = Instrument_Serif({ variable: "--font-display", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });
const body = Instrument_Sans({ variable: "--font-body", subsets: ["latin"] });

// What every page starts from. A page adds its own title, which is finished with the studio's name. Shared links
// show the platform's name, description and picture unless a public page sets its own. The favicon comes from
// app/favicon.ico and the home screen details from app/manifest.ts. See docs/reference/metadata.md.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  // Matches the Referrer-Policy header in next.config.ts: no page address is ever passed on to another site.
  referrer: "no-referrer",
  title: { default: SITE_TITLE, template: TITLE_TEMPLATE },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  ...SHARE_DEFAULTS,
  icons: {
    icon: [
      { url: "/brand/studio-anju-icon.svg", type: "image/svg+xml" },
      { url: "/brand/studio-anju-icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/brand/studio-anju-icon.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/brand/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "default" },
  // Order numbers, amounts and measurements are not phone numbers, so phones must not turn them into call links.
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f2ee" },
    { media: "(prefers-color-scheme: dark)", color: "#121110" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-AU" suppressHydrationWarning className={`${display.variable} ${body.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <TooltipProvider delay={150}>{children}</TooltipProvider>
          <Toaster position="top-center" />
        </ThemeProvider>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
