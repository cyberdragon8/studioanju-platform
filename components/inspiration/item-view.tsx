"use client";

import { Check, Ellipsis, ExternalLink, LayoutTemplate, Maximize2, RefreshCw, ShoppingBag, SwatchBook, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { deleteItem, generateConcepts, setKeyImage, updateItem } from "@/app/(app)/projects/inspiration-actions";
import { ShopThisPhoto } from "@/components/pictures/shop-this-photo";
import { smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** The picture, large, opening full screen on click. */
export function ImageViewer({ src, alt }: { src: string; alt: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className="group relative block w-full cursor-zoom-in overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10">
        {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
        <img src={src} alt={alt} className="block aspect-[4/3] w-full object-cover" />
        <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-card/90 px-2 py-1 text-[12px] font-medium opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          <Maximize2 aria-hidden className="size-3.5" strokeWidth={1.8} />
          View Full Screen
        </span>
      </button>
      <dialog ref={dialog} aria-label="Picture, full screen" className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/95 p-0 backdrop:bg-black/80" onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}>
        <div className="flex h-full flex-col">
          <div className="flex justify-end p-3">
            <button type="button" onClick={() => dialog.current?.close()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md px-3 text-sm font-medium text-white hover:bg-white/10">
              <X aria-hidden className="size-5" />
              Close
            </button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
          <img src={src} alt={alt} className="mx-auto min-h-0 flex-1 object-contain p-4" />
        </div>
      </dialog>
    </>
  );
}

type Values = { note: string; roomId: string; onMoodboard: boolean };

/** What Add to Style Profile does, shown on hover. */
const profileHint = "Shapes the look used for schemes and product matching";

/**
 * The picture's actions as one row of compact buttons: Shop This Photo first and filled, then Add to Style Profile
 * (or In Style Profile, which takes it off again), Move to Room, Regenerate, Delete with a confirm, and More (Open
 * Style Profile).
 */
export function ItemActions({ projectId, itemId, rooms, values, prompt, backHref, profileHref, inProfile }: { projectId: string; itemId: string; rooms: { id: string; name: string }[]; values: Values; prompt: string | null; backHref: string; profileHref: string; inProfile: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const moveTo = async (roomId: string) => {
    if (roomId === values.roomId) return;
    setBusy("move");
    const result = await updateItem(projectId, itemId, { ...values, roomId }).catch(() => null);
    setBusy(null);
    if (!result?.ok) return toast.error("The picture could not be moved. Try again.");
    toast.success(`Moved to ${rooms.find((r) => r.id === roomId)?.name ?? "the Whole Project"}`);
    router.refresh();
  };
  const regenerate = async () => {
    if (!prompt) return;
    setBusy("again");
    const result = await generateConcepts(projectId, { prompt, roomId: values.roomId, count: "1" }).catch(() => null);
    setBusy(null);
    if (!result?.ok) return toast.error("A new picture could not be made just now. Try again in a moment.");
    toast.success("A new picture was made");
    router.push(backHref);
    router.refresh();
  };
  const toggleProfile = async () => {
    setBusy("profile");
    const result = await setKeyImage(projectId, itemId, !inProfile).catch(() => null);
    setBusy(null);
    if (!result?.ok) return toast.error("The style profile could not be changed. Try again.");
    toast.success(inProfile ? "Taken off the style profile" : "Added to the style profile. Review it on Inspiration.");
    router.refresh();
  };
  const remove = async () => {
    setBusy("delete");
    const result = await deleteItem(projectId, itemId).catch(() => null);
    setBusy(null);
    if (!result?.ok) return toast.error("The picture could not be deleted. Try again.");
    toast.success("Picture deleted");
    router.push(backHref);
    router.refresh();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ShopThisPhoto projectId={projectId} source="inspiration" id={itemId} look={smallPrimary}>
        <ShoppingBag aria-hidden strokeWidth={1.8} />
        Shop This Photo
      </ShopThisPhoto>
      <button type="button" onClick={toggleProfile} disabled={busy !== null} aria-pressed={inProfile} title={inProfile ? `${profileHint}. Click to take it off.` : profileHint} className={cn(smallAction, "cursor-pointer")}>
        {inProfile ? <Check aria-hidden strokeWidth={2} /> : <SwatchBook aria-hidden strokeWidth={1.8} />}
        {busy === "profile" ? "Saving" : inProfile ? "In Style Profile" : "Add to Style Profile"}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger disabled={busy !== null} className={cn(smallAction, "cursor-pointer outline-none")}>
          <LayoutTemplate aria-hidden strokeWidth={1.8} />
          {busy === "move" ? "Moving" : "Move to Room"}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Move to</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={values.roomId} onValueChange={(v) => void moveTo(String(v))}>
              {[{ id: "", name: "Whole Project" }, ...rooms].map((r) => (
                <DropdownMenuRadioItem key={r.id || "all"} value={r.id} className="min-h-9 pr-9">
                  {r.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {prompt ? (
        <button type="button" onClick={regenerate} disabled={busy !== null} className={cn(smallAction, "cursor-pointer")}>
          <RefreshCw aria-hidden strokeWidth={1.8} />
          {busy === "again" ? "Making" : "Regenerate"}
        </button>
      ) : null}
      {confirming ? (
        <span className="inline-flex items-center gap-2">
          <Button type="button" variant="destructive" size="sm" onClick={remove} disabled={busy !== null}>
            {busy === "delete" ? "Deleting" : "Confirm Delete"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
            Keep
          </Button>
        </span>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} disabled={busy !== null} className={cn(smallAction, "cursor-pointer text-destructive hover:bg-destructive/10 hover:ring-destructive/30 [&_svg]:text-destructive")}>
          <Trash2 aria-hidden strokeWidth={1.8} />
          Delete
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger aria-label="More Actions" title="More Actions" className={cn(smallAction, "w-8 cursor-pointer px-0 outline-none pointer-coarse:w-10")}>
          <Ellipsis aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          <DropdownMenuItem render={<Link href={profileHref} />}>
            <ExternalLink aria-hidden className="size-4" />
            Open Style Profile
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
