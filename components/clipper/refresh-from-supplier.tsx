"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { acceptRefresh, checkSupplierPage } from "@/app/(app)/catalogue/add-from-link/actions";
import { FormError } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { formatSupplierPrice } from "@/lib/pricing/poa";
import { previewImageSrc } from "@/lib/catalogue/picture-address";

type Result = Extract<Awaited<ReturnType<typeof checkSupplierPage>>, { ok: true }>;
type Row = { key: string; label: string; before: React.ReactNode; after: React.ReactNode };

const stock = (available: boolean) => (available ? "In stock" : "Out of stock");
const thumb = "size-16 rounded-lg bg-white object-contain p-1 ring-1 ring-foreground/[0.08]";

// One click reads the supplier's page again and shows what is different. Each change is ticked to accept it.
export function RefreshFromSupplier({ productId }: { productId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [off, setOff] = useState<string[]>([]);

  async function check() {
    setBusy(true);
    setError(null);
    setResult(null);
    setOff([]);
    const answer = await checkSupplierPage(productId).catch(() => null);
    setBusy(false);
    if (!answer) return setError("The supplier's page could not be read. Check your connection and try again.");
    if (!answer.ok) return setError(answer.formError);
    setResult(answer);
  }

  const diff = result?.diff;
  const rows: Row[] = diff
    ? [
        ...(diff.name ? [{ key: "name", label: "Name", before: diff.name.before, after: diff.name.after }] : []),
        ...(diff.image
          ? [
              {
                key: "image",
                label: "Picture",
                // eslint-disable-next-line @next/next/no-img-element -- the supplier's picture, fetched for review by the platform
                before: diff.image.before ? <img src={previewImageSrc(diff.image.before) ?? ""} alt="Picture now" referrerPolicy="no-referrer" className={thumb} /> : "No picture",
                // eslint-disable-next-line @next/next/no-img-element -- the supplier's picture, fetched for review by the platform
                after: <img src={previewImageSrc(diff.image.after) ?? ""} alt="Picture on the supplier's page" referrerPolicy="no-referrer" className={thumb} />,
              },
            ]
          : []),
        ...diff.variants.flatMap((v) => [
          ...(v.price ? [{ key: `price:${v.variantId}`, label: diff.variants.length > 1 || v.label !== "Standard" ? `Retail Price, ${v.label}` : "Retail Price", before: formatSupplierPrice(v.price.before), after: formatSupplierPrice(v.price.after) }] : []),
          ...(v.availability ? [{ key: `stock:${v.variantId}`, label: diff.variants.length > 1 || v.label !== "Standard" ? `Availability, ${v.label}` : "Availability", before: stock(v.availability.before), after: stock(v.availability.after) }] : []),
        ]),
      ]
    : [];
  const on = (key: string) => !off.includes(key);

  async function accept() {
    if (!diff) return;
    setSaving(true);
    const answer = await acceptRefresh(productId, {
      name: diff.name && on("name") ? diff.name.after : null,
      imageUrl: diff.image && on("image") ? diff.image.after : null,
      variants: diff.variants.map((v) => ({ variantId: v.variantId, retailCents: v.price && on(`price:${v.variantId}`) ? v.price.after : null, available: v.availability && on(`stock:${v.variantId}`) ? v.availability.after : null })),
    }).catch(() => null);
    setSaving(false);
    if (!answer) return setError("That did not save. Check your connection and try again.");
    if (!answer.ok) return setError(answer.formError);
    toast.success(answer.changed === 1 ? "1 change saved" : `${answer.changed} changes saved`);
    setResult(null);
    router.refresh();
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Button type="button" variant="outline" onClick={check} disabled={busy || saving}>
          {busy ? "Reading the Supplier Page" : "Refresh From the Supplier Page"}
        </Button>
        {result && !result.changed ? (
          <p role="status" className="text-sm text-muted-foreground">
            Nothing has changed. The name, picture, price and availability match the supplier&apos;s page.
          </p>
        ) : null}
      </div>
      <FormError message={error} />
      {result?.foreignCurrency ? <p className="text-sm text-muted-foreground">The page shows its price in {result.foreignCurrency}, so the price was not compared.</p> : null}

      {result?.changed ? (
        <div role="region" aria-label="Changes on the supplier's page" className="rounded-xl bg-background/70 p-4 ring-1 ring-foreground/[0.06] sm:p-5">
          <p className="font-medium">The Supplier&apos;s Page Has Changed</p>
          <p className="mt-1 text-sm text-muted-foreground">Tick what to accept. A new price is added to the price history. Your trade price is kept.</p>
          <ul className="mt-4 grid gap-3">
            {rows.map((row) => (
              <li key={row.key}>
                <label className="grid cursor-pointer gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/[0.08] sm:grid-cols-[auto_minmax(0,10rem)_1fr_1fr] sm:items-center">
                  <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={on(row.key)} onChange={() => setOff((list) => (list.includes(row.key) ? list.filter((k) => k !== row.key) : [...list, row.key]))} aria-label={`Accept the new ${row.label.toLowerCase()}`} />
                  <span className="text-sm font-medium">{row.label}</span>
                  <span className="text-sm">
                    <span className="block text-xs text-muted-foreground">Now</span>
                    <span className="mt-0.5 block break-words">{row.before}</span>
                  </span>
                  <span className="text-sm">
                    <span className="block text-xs text-muted-foreground">On the Supplier&apos;s Page</span>
                    <span className="mt-0.5 block break-words font-medium">{row.after}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap items-center gap-5">
            <Button type="button" onClick={accept} disabled={saving || rows.every((r) => !on(r.key))}>
              {saving ? "Saving" : "Accept Ticked Changes"}
            </Button>
            <button type="button" className="text-sm underline underline-offset-4" onClick={() => setResult(null)}>
              Ignore
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
