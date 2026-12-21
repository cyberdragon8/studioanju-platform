import type { Metadata } from "next";
import { SettingsCard } from "@/components/settings/kit";
import { SettingsGrid, SettingsHeader, SettingsPage } from "@/components/settings/page-parts";
import { HelpTip } from "@/components/help-tip";
import { requirePermission } from "@/lib/auth/session";
import { getBranding } from "@/lib/studio/branding";
import { BrandingForm } from "./branding-form";
import { LogoUpload } from "./logo-upload";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Studio Branding" };

export default async function BrandingPage() {
  const ctx = await requirePermission("studio.manage_branding");
  const branding = await getBranding(ctx.studio.id);
  const hasLogo = Boolean(branding?.logoUrl);
  const hasColours = Boolean(branding?.primaryColor);

  return (
    <SettingsPage>
      <SettingsHeader title="Studio Branding" intro="Your logo and colours on presentations, proposals and emails." route="/settings/branding" />

      <SettingsGrid
        aside={
          <SettingsCard
            id="logo"
            guide="branding.logo"
            title="Logo"
            line={
              <span className="inline-flex items-center gap-1">
                PNG, JPG or WebP, under 2 MB. <HelpTip tip="branding.logo" />
              </span>
            }
            status={hasLogo ? { tone: "good", text: "Ready" } : { tone: "attention", text: "Not Added" }}
            explain={<p>Add one logo for light backgrounds and one for dark. The dark one is used on dark email headers and presentation covers.</p>}
          >
            <div className="grid gap-4">
              <div className="grid gap-2">
                <div className="flex h-24 items-center justify-center rounded-lg bg-white p-4 ring-1 ring-foreground/[0.08]">
                  {branding?.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- studio logo, may be an uploaded file
                    <img src={branding.logoUrl} alt={`${ctx.studio.name} logo on a light background`} className="max-h-14 max-w-52 object-contain" />
                  ) : (
                    <p className="text-sm text-neutral-600">No logo yet</p>
                  )}
                </div>
                <LogoUpload which="light" label="Replace Logo for Light Backgrounds" />
              </div>
              <div className="grid gap-2">
                <div className="flex h-24 items-center justify-center rounded-lg bg-[#1a1714] p-4">
                  {branding?.logoOnDarkUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- studio logo, may be an uploaded file
                    <img src={branding.logoOnDarkUrl} alt={`${ctx.studio.name} logo on a dark background`} className="max-h-14 max-w-52 object-contain" />
                  ) : (
                    <p className="text-sm text-neutral-300">No logo yet</p>
                  )}
                </div>
                <LogoUpload which="dark" label="Replace Logo for Dark Backgrounds" />
              </div>
            </div>
          </SettingsCard>
        }
      >
        <SettingsCard id="colours" title="Colours" line="The preview changes as you type." status={hasColours ? { tone: "good", text: "Ready" } : { tone: "neutral", text: "Using Defaults" }}>
          <BrandingForm studioName={ctx.studio.name} logoUrl={branding?.logoUrl ?? null} initial={{ primaryColor: branding?.primaryColor ?? "#1a1714", accentColor: branding?.accentColor ?? "#c4453f" }} />
        </SettingsCard>
      </SettingsGrid>
    </SettingsPage>
  );
}
