import type { Metadata } from "next";
import { EmailFrame, EmailPreviewPicker } from "@/components/mail/email-preview";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { SettingsHeader, SettingsPage } from "@/components/settings/page-parts";
import { Pill } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { appBaseUrl } from "@/lib/email";
import { applyFooter, footerFor } from "@/lib/email/footer";
import { platformIdentity, studioIdentity } from "@/lib/email/identity";
import { audienceLabels, classLabels, getKind } from "@/lib/email/kinds";
import { assetOrigin } from "@/lib/email/layout";
import { sampleById, sampleList } from "@/lib/email/samples";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

// Kept out of search engines by the signed in layout, like every page here.
export const metadata: Metadata = { title: "Email Previews" };

// Every email the platform sends, filled with made up sample data and finished with this studio's own footer, so
// the studio can see what its clients, suppliers, trades and team receive. For people who can manage the studio.
export default async function EmailPreviewsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requirePermission("studio.manage_branding");
  const [raw, studio] = await Promise.all([searchParams, studioIdentity(ctx.studio.id).catch(() => null)]);
  const pick = typeof raw.email === "string" ? raw.email : "";
  const sample = sampleById(pick) ?? sampleById(sampleList[0].id)!;
  const width = raw.width === "375" ? 375 : 600;
  const kind = getKind(sample.kind)!;
  const studioName = studio?.studioName ?? ctx.studio.name;
  const message = applyFooter(
    { html: sample.html, text: sample.text },
    footerFor({ kind, identity: kind.sender === "studio" && studio ? studio.identity : platformIdentity(), studioName, origin: appBaseUrl(), unsubscribeUrl: "#unsubscribe" }),
  );
  // Images load from this app, so the preview shows the latest artwork before it reaches the live site.
  const html = message.html.replaceAll(`${assetOrigin}/brand/`, "/brand/");

  return (
    <SettingsPage>
      <SettingsHeader title="Email Previews" intro="Every email the platform sends, filled with sample details. Nothing here is sent." route="/settings/email/previews" back={<Link href="/settings/email" className="group -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-[13px] text-muted-foreground transition-colors hover:text-foreground pointer-fine:min-h-0"><ArrowLeft aria-hidden className="size-3.5 transition-transform group-hover:-translate-x-0.5" strokeWidth={1.8} />Email Settings</Link>} />
      <div className="grid gap-8">
        <EmailPreviewPicker samples={sampleList} current={sample.id} width={width} />
        <div className="grid gap-2 text-sm">
          <p className="text-base font-medium">{sample.subject}</p>
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <Pill>{classLabels[kind.class]}</Pill>
            <span>To {kind.audience.map((a) => audienceLabels[a]).join(" or ")}</span>
            <span aria-hidden>·</span>
            <span>From {kind.sender === "studio" ? studioName : "Studio Anju"}</span>
          </div>
        </div>
        <EmailFrame html={html} width={width} title={`Preview of ${sample.label}`} />
        <details className="rounded-xl bg-muted/40 px-5 py-4 text-sm ring-1 ring-foreground/8">
          <summary className="cursor-pointer font-medium">Plain Text Version</summary>
          <pre className="mt-4 whitespace-pre-wrap font-sans leading-relaxed text-muted-foreground">{message.text}</pre>
        </details>
      </div>
    </SettingsPage>
  );
}
