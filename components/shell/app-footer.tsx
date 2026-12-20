import { ArrowUpRight, BadgeCheck, LifeBuoy, MapPin } from "lucide-react";
import { cacheLife } from "next/cache";
import Link from "next/link";
import { cn } from "@/lib/utils";

type FooterLink = { href: string; label: string };

/**
 * The footer under every signed in page, and under the public legal pages: one slim row at the width of the page
 * content, in three zones. Who and where on the left, the help and legal links in the middle, and Contact Support,
 * the one action, on the right. It wraps by zone on narrow screens. Visitors who are not signed in see a sign in link in place of the help links.
 */
// The year for the copyright line. Cached so pages built ahead of time can include it.
async function currentYear() {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}

// Clients only see help written for them, so the studio's own articles are left out of their footer.
async function isClient() {
  // Loaded only for signed in pages, so the public legal pages never load the session code.
  const { getContext } = await import("@/lib/auth/session");
  return (await getContext())?.role === "client";
}

export async function AppFooter({ audience = "app", className }: { audience?: "app" | "public"; className?: string }) {
  const [year, client] = await Promise.all([currentYear(), audience === "app" ? isClient() : false]);
  // Link names here are kept different from the side menu's, so each name on a page stays unique.
  const help: { title: string; links: FooterLink[] } =
    audience === "public"
      ? { title: "Account", links: [{ href: "/sign-in", label: "Sign In" }] }
      : {
          title: "Help",
          links: [
            { href: "/help", label: "Help" },
            ...(client ? [] : [{ href: "/help/getting-started", label: "Getting Started" }]),
            { href: "/help/keyboard-shortcuts", label: "Shortcuts" },
            ...(client ? [] : [{ href: "/help/whats-new", label: "What's New" }]),
          ],
        };
  const legal: FooterLink[] = [
    { href: "/privacy", label: "Privacy" },
    { href: "/terms", label: "Terms" },
  ];
  const release = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7);

  const link = "rounded-sm text-foreground/70 underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  const links: FooterLink[] = [...help.links, ...legal];

  return (
    <footer className={cn("border-t border-border/80 py-4 text-xs leading-5 text-muted-foreground", className)}>
      {/* One row in three zones: who and where on the left, the links in the middle, the one action on the right. */}
      <div className="flex flex-col items-center gap-3 text-center lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-8 lg:text-left">
        <ul aria-label="About this service" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 whitespace-nowrap lg:justify-self-start lg:justify-start">
          <li>&copy; {year} Studio Anju</li>
          <li title="Australian Owned" className="inline-flex items-center gap-1.5">
            <BadgeCheck aria-hidden className="size-3.5 text-brand/80" strokeWidth={1.7} />
            <span className="max-2xl:sr-only">Australian Owned</span>
          </li>
          <li title="Hosted in Sydney" className="inline-flex items-center gap-1.5">
            <MapPin aria-hidden className="size-3.5 text-brand/80" strokeWidth={1.7} />
            <span className="max-2xl:sr-only">Hosted in Sydney</span>
          </li>
          {release ? <li className="text-muted-foreground/60 max-2xl:hidden">Release {release}</li> : null}
        </ul>

        <nav aria-label={`${help.title} and legal links`} className="min-w-0 lg:justify-self-center">
          <ul className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            {links.map((l) => (
              <li key={l.href} className="inline-flex items-center">
                <Link href={l.href} className={link}>
                  {l.label}
                </Link>
              </li>
            ))}
            <li className="inline-flex items-center">
              <a href="https://studioanju.com.au" target="_blank" rel="noreferrer noopener" className={cn(link, "inline-flex items-center gap-0.5")}>
                Website
                <ArrowUpRight aria-hidden className="size-3 opacity-70" />
              </a>
            </li>
          </ul>
        </nav>

        {audience === "app" ? (
          <Link
            href="/help/support"
            className="inline-flex h-7 lg:justify-self-end items-center gap-1.5 rounded-md px-2.5 font-medium text-foreground/85 ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-card hover:text-foreground hover:ring-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:h-11"
          >
            <LifeBuoy aria-hidden className="size-3.5" strokeWidth={1.7} />
            Contact Support
          </Link>
        ) : null}
      </div>
    </footer>
  );
}
