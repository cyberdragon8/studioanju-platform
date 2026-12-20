import { ChevronRight, House, Package } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CatalogueTabs } from "@/components/catalogue/catalogue-tabs";
import { ConnectionList, PasteKey } from "@/components/clipper/connections";
import { SetupSteps } from "@/components/clipper/setup-steps";
import { SettingsCard } from "@/components/settings/kit";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { listRecentClips, listTokens } from "@/lib/clipper/auth";
import { CLIPPER_VERSION, configuredExtensionId, lastUsedText, whenText } from "@/lib/clipper/connect";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Web Clipper" };

const DOWNLOAD = "/downloads/studio-anju-web-clipper.zip";

const privacy = [
  "It only reads the page you have open, and only when you click it.",
  "It sends nothing until you choose Send, and never your passwords or history.",
  "Pictures and files you tick are copied into your studio's library.",
  "Check your trade agreement before saving a supplier's trade only prices or files.",
  "On a property listing, your own browser downloads the photos. Studio Anju never visits the listing site.",
  "Import Photos and Floor Plan opens the home's listing in your browser, sends its photos once, then closes the tab.",
];

// Part of the catalogue, where clipped products land. Three steps at the top get the Web Clipper going, then
// the person's connected browsers sit beside the studio's latest clips. A connection is tied to the person and
// this studio. The old address, /settings/clipper, redirects here (next.config.ts).
export default async function WebClipperPage() {
  const ctx = await requirePermission("suppliers.manage");
  const [connections, clips] = await Promise.all([listTokens(ctx.studio.id, ctx.user.id), listRecentClips(ctx.studio.id)]);
  const now = new Date();

  return (
    <>
      <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, { label: "Web Clipper" }]} />
      <div>
        <PageHeader eyebrow="Sourcing" title="Web Clipper" intro="Save a product from any website into your catalogue or onto a project item, or a property listing into a project." route="/catalogue/clipper" />
        <CatalogueTabs current="clipper" />
      </div>

      <div className="grid gap-6">
      <SetupSteps download={DOWNLOAD} version={CLIPPER_VERSION} extensionId={configuredExtensionId()} connectedOn={connections[0]?.name ?? null} />

      <div className="grid items-stretch gap-6 lg:grid-cols-2">
        <SettingsCard title="Your Connections" line={`Browsers where the Web Clipper saves as you, ${ctx.user.name}.`} guide="clipper.connections" className="h-full">
          <div className="grid gap-4">
            <ConnectionList connections={connections.map((c) => ({ id: c.id, name: c.name, lastUsed: lastUsedText(c.lastUsedAt, now) }))} />
            <PasteKey />
          </div>
        </SettingsCard>

        <SettingsCard title="Recent Clips" line="The latest products and listings your studio saved." guide="clipper.recent" className="h-full">
          {clips.length ? (
            <ul aria-label="Recent clips" className="grid gap-1">
              {clips.map((c) => (
                <li key={c.key}>
                  <Link href={c.href} className="group flex items-center gap-3 rounded-xl p-1.5 transition-colors hover:bg-muted/60">
                    <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/[0.06]">
                      {c.image ? (
                        // eslint-disable-next-line @next/next/no-img-element -- product pictures come from many websites
                        <img src={c.image} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" className={c.kind === "Product" ? "size-full bg-white object-contain p-1" : "size-full object-cover"} />
                      ) : c.kind === "Product" ? (
                        <Package aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.6} />
                      ) : (
                        <House aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.6} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium group-hover:underline group-hover:underline-offset-4">{c.title}</span>
                      <span className="block truncate text-[13px] text-muted-foreground">
                        {c.kind}, {c.detail}. {c.by}, {whenText(c.at, now)}
                      </span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/70" strokeWidth={1.8} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing clipped yet.</p>
          )}
        </SettingsCard>
      </div>

      <details className="group rise rounded-2xl bg-card px-5 py-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-6" data-guide="clipper.privacy">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-sans text-base font-semibold pointer-fine:min-h-0 [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-90" strokeWidth={2} />
          Privacy
        </summary>
        <ul className="mt-3 grid list-disc gap-1.5 pl-9 text-sm leading-relaxed text-muted-foreground">
          {privacy.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </details>
      </div>
    </>
  );
}
