"use client";

import { RefreshCw, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { refreshSupplierLogo, setSupplierLogoTile } from "@/app/(app)/suppliers/actions";
import { genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { DARK_TILE, WHITE_TILE, type SupplierMark } from "@/lib/suppliers/logo-parse";
import { cn } from "@/lib/utils";

const tiles = [
  { value: WHITE_TILE, label: "White" },
  { value: DARK_TILE, label: "Dark" },
] as const;

/**
 * The supplier's logo and where it came from, with Refresh Logo (look on their home page again) and Upload Logo
 * (an uploaded logo wins and is never replaced overnight). Studio admins only. Also sets the tile behind the
 * logo, for a light logo that needs a dark tile.
 */
export function LogoControls({ supplierId, name, mark, status, hasWebsite }: { supplierId: string; name: string; mark: SupplierMark; status: string; hasWebsite: boolean }) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"refresh" | "upload" | "tile" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setError(null);
    setBusy("refresh");
    const result = await refreshSupplierLogo(supplierId).catch(() => null);
    setBusy(null);
    if (!result?.ok) return setError(result && "formError" in result ? result.formError : genericFailure);
    toast.success("Logo updated");
    router.refresh();
  };

  const upload = async (file: File) => {
    setError(null);
    setBusy("upload");
    const body = new FormData();
    body.set("file", file);
    const response = await fetch(`/api/suppliers/${supplierId}/logo`, { method: "POST", body }).catch(() => null);
    setBusy(null);
    if (input.current) input.current.value = "";
    if (!response?.ok) return setError((await response?.json().catch(() => null))?.error ?? "The logo could not be uploaded. Try again.");
    toast.success("Logo uploaded");
    router.refresh();
  };

  const setTile = async (value: string) => {
    setError(null);
    setBusy("tile");
    const result = await setSupplierLogoTile(supplierId, value).catch(() => null);
    setBusy(null);
    if (!result?.ok) return setError(result && "formError" in result ? result.formError : genericFailure);
    router.refresh();
  };

  return (
    <section aria-labelledby={`${id}-title`} data-guide="suppliers.logo" className="mb-5 rounded-xl bg-background/70 px-4 py-3.5 ring-1 ring-foreground/[0.06]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <SupplierLogo name={name} mark={mark} size={56} />
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-title`} className="font-sans text-sm font-medium tracking-normal">
            Logo
          </h3>
          <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{status}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" disabled={busy !== null || !hasWebsite} title={hasWebsite ? undefined : "Add their website first"} onClick={refresh} className="pointer-coarse:h-11">
            <RefreshCw aria-hidden className={cn("size-4", busy === "refresh" && "animate-spin motion-reduce:animate-none")} />
            {busy === "refresh" ? "Looking" : "Refresh Logo"}
          </Button>
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => input.current?.click()} className="pointer-coarse:h-11">
            <Upload aria-hidden className="size-4" />
            {busy === "upload" ? "Uploading" : "Upload Logo"}
          </Button>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" className="sr-only" tabIndex={-1} aria-label={`Upload a logo for ${name}`} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
        </div>
      </div>
      {mark.src ? (
        <fieldset className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
          <legend className="sr-only">Tile Behind the Logo</legend>
          <span aria-hidden className="text-muted-foreground">
            Tile Behind the Logo
          </span>
          {tiles.map((t) => {
            const chosen = (mark.background ?? WHITE_TILE) === t.value;
            return (
              <button
                key={t.value}
                type="button"
                aria-pressed={chosen}
                disabled={busy !== null}
                onClick={() => !chosen && void setTile(t.value)}
                className={cn("inline-flex h-8 items-center gap-2 rounded-md px-2.5 ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 aria-pressed:ring-foreground/60 aria-pressed:font-medium pointer-coarse:h-11")}
              >
                <span aria-hidden className="size-3.5 rounded-[3px] ring-1 ring-inset ring-foreground/20" style={{ backgroundColor: t.value }} />
                {t.label}
              </button>
            );
          })}
        </fieldset>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-[13px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
