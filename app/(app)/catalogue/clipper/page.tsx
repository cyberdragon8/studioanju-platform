import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CatalogueTabs } from "@/components/catalogue/catalogue-tabs";
import { TokenManager } from "@/components/clipper/token-manager";
import { SettingsCard } from "@/components/settings/kit";
import { SettingsGrid } from "@/components/settings/page-parts";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { listRecentClips, listTokens } from "@/lib/clipper/auth";
import { formatDateTime, formatTimestamp } from "@/lib/format";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Web Clipper" };

const DOWNLOAD = "/downloads/studio-anju-web-clipper.zip";

const steps = [
  { title: "Download and Unzip", text: "Download the Web Clipper below and unzip it. Keep the folder somewhere it will stay, such as Documents." },
  { title: "Open Your Browser's Extensions Page", text: "In Chrome, go to chrome://extensions. In Edge, go to edge://extensions." },
  { title: "Turn On Developer Mode", text: "Chrome has the switch at the top right. Edge has it in the left side menu." },
  { title: "Choose Load Unpacked", text: "Pick the unzipped folder, the one that holds manifest.json. Studio Anju Web Clipper appears in the list." },
  { title: "Pin It and Connect", text: "Pin the Web Clipper to the toolbar, open it, and paste a token from this page." },
];

// Part of the catalogue, where clipped products land. Each person makes their own tokens here. A token is tied to
// the person and this studio. The old address, /settings/clipper, redirects here (next.config.ts).
export default async function WebClipperPage() {
  const ctx = await requirePermission("suppliers.manage");
  const [tokens, clips] = await Promise.all([listTokens(ctx.studio.id, ctx.user.id), listRecentClips(ctx.studio.id)]);

  return (
    <>
      <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, { label: "Web Clipper" }]} />
      <div>
        <PageHeader eyebrow="Sourcing" title="Web Clipper" intro="Save a product from any website into your catalogue or onto a project item, or a property listing into a project." route="/catalogue/clipper" />
        <CatalogueTabs current="clipper" />
      </div>

      <SettingsGrid
        aside={
          <>
            <SettingsCard
              title="Your Tokens"
              line={`The Web Clipper signs in as you, ${ctx.user.name}.`}
              status={tokens.length ? { tone: "good", text: tokens.length === 1 ? "1 Token" : `${tokens.length} Tokens` } : { tone: "attention", text: "No Token Yet" }}
              explain={<p>A token can only clip products and property listings. It cannot read prices, clients or anything else, and you can revoke it at any time.</p>}
            >
              <div data-guide="clipper.tokens">
                <TokenManager tokens={tokens.map((t) => ({ id: t.id, name: t.name, prefix: t.prefix, created: formatTimestamp(t.createdAt), lastUsed: t.lastUsedAt ? `Last used ${formatDateTime(t.lastUsedAt)}.` : "Not used yet." }))} />
              </div>
            </SettingsCard>
            <SettingsCard title="Recent Clips" line={clips.length ? "The latest products your studio saved with the Web Clipper." : "Products saved with the Web Clipper show here."}>
              {clips.length ? (
                <ul data-guide="clipper.recent" className="grid gap-2.5 text-sm">
                  {clips.map((c) => (
                    <li key={`${c.productId}-${c.createdAt.toISOString()}`} className="grid gap-0.5">
                      <Link href={`/catalogue/${c.productId}`} className="font-medium underline-offset-4 hover:underline">
                        {c.name}
                      </Link>
                      <span className="text-[13px] text-muted-foreground">
                        {c.supplier}, by {c.addedByName}, {formatDateTime(c.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing clipped yet.</p>
              )}
            </SettingsCard>
            <SettingsCard title="How It Treats Websites" line="It only reads the page you have open, when you click it.">
              <ul className="grid gap-2 text-sm leading-relaxed text-muted-foreground">
                <li>It never browses on its own, and it sends nothing until you choose Send.</li>
                <li>Pictures and specification files you tick are copied into your studio&apos;s library by Studio Anju, from public web addresses only.</li>
                <li>Check your trade agreement with a supplier before saving their trade-only prices or files.</li>
                <li>On a realestate.com.au or domain.com.au listing you are viewing, Clip This Listing sends its photos and floor plans to a project. Your browser downloads them, with your permission, from the listing you have open.</li>
              </ul>
            </SettingsCard>
          </>
        }
      >
        <SettingsCard title="Install the Extension" line="For Chrome and Edge on a computer. It takes about two minutes." explain={<p>A store listing is on the way. Until then the Web Clipper is loaded by hand, using the steps below.</p>}>
          <ol data-guide="clipper.install" className="grid gap-4">
            {steps.map((step, i) => (
              <li key={step.title} className="grid grid-cols-[2rem_1fr] gap-3">
                <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-muted text-sm font-semibold text-foreground/75 tabular-nums lining-nums">
                  {i + 1}
                </span>
                <div>
                  <p className="font-medium">{step.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-5 flex flex-wrap items-center gap-4 border-t border-border/70 pt-5">
            <a href={DOWNLOAD} download className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 text-sm font-medium pointer-coarse:h-11 text-primary-foreground transition-opacity hover:opacity-90">
              <Download aria-hidden className="size-4" strokeWidth={1.8} />
              Download the Web Clipper
            </a>
            <p className="text-sm text-muted-foreground">For a new version, download it again, replace the folder and choose Reload.</p>
          </div>
        </SettingsCard>
      </SettingsGrid>
    </>
  );
}
