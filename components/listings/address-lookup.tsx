"use client";

import { ExternalLink, Search } from "lucide-react";
import Link from "next/link";
import { useWatch, type Control } from "react-hook-form";
import { smallAction } from "@/components/projects/workspace/ui";
import { realestateSearchUrl } from "@/lib/listings/address";
import { cn } from "@/lib/utils";
import type { ProjectInput } from "@/lib/validation/projects";

/**
 * Find on realestate.com.au: opens realestate.com.au's own search for the site address in a new tab, in the
 * designer's own browser. Nothing is fetched by the studio. Shown under the site address at setup and on The Property.
 */
export function RealestateLink({ address, className, button = false, small = false }: { address: string | null | undefined; className?: string; button?: boolean; small?: boolean }) {
  if (small) {
    // The small outlined button that sits in a row of matching buttons, as on The Home on the Brief page.
    return (
      <a href={realestateSearchUrl(address) ?? "https://www.realestate.com.au/"} target="_blank" rel="noreferrer noopener" className={cn(smallAction, className)}>
        <ExternalLink aria-hidden />
        Open on realestate.com.au
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }
  const href = realestateSearchUrl(address) ?? "https://www.realestate.com.au/";
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className={cn(
        button
          ? "inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-foreground px-3.5 text-[13px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:h-10"
          : "inline-flex items-center gap-1.5 text-sm font-medium underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground",
        className,
      )}
    >
      {button ? <Search aria-hidden className="size-3.5" strokeWidth={1.9} /> : null}
      Find on realestate.com.au
      <ExternalLink aria-hidden className={cn("size-3.5", button ? "opacity-70" : "text-muted-foreground")} strokeWidth={1.8} />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** The one line that says what to do once the listing is open. */
export function ClipNote({ className, setup = false }: { className?: string; setup?: boolean }) {
  return (
    <p className={cn("text-[13px] text-muted-foreground", className)}>
      {setup ? "Once the project is created, open the listing and use Clip This Listing in the " : "Open the listing there, then use Clip This Listing in the "}
      {/* At setup it opens in a new tab, so nothing typed in the form is lost. */}
      <Link href="/catalogue/clipper" target={setup ? "_blank" : undefined} className="underline underline-offset-4 hover:text-foreground">
        Web Clipper
      </Link>
      .
    </p>
  );
}

/** Under the Site Address field at project setup: the search link and its note, once an address is typed. */
export function AddressLookup({ address, setup = true, className }: { address: string | null | undefined; setup?: boolean; className?: string }) {
  if (!address?.trim()) return null;
  return (
    <div className={cn("grid gap-0.5", className)} data-guide="property.lookup">
      <RealestateLink address={address} className="self-start" />
      <ClipNote setup={setup} />
    </div>
  );
}

/** The same, for the project details form, following what is typed in its Site Address field. */
export function SiteAddressLookup({ control, setup }: { control: Control<ProjectInput>; setup: boolean }) {
  const address = useWatch({ control, name: "siteAddress" });
  return <AddressLookup address={address} setup={setup} className="mt-2" />;
}
