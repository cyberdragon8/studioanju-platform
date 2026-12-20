"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { deleteSitePhoto, sitePhotoToInspiration, updateSitePhoto } from "@/app/(app)/projects/listing-actions";
import { ShopThisPhoto } from "@/components/pictures/shop-this-photo";
import { iconActionDanger, quiet, textAction } from "@/components/projects/workspace/ui";
import { cn } from "@/lib/utils";

type Room = { id: string; name: string };
export type SitePhotoView = { id: string; tag: "exterior" | "interior"; roomId: string | null; caption: string | null; inInspiration: boolean; fromListing: boolean };

const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-card px-2.5 text-[13px] pointer-coarse:h-11";

// One site photo with its tag and room, which save as soon as they change, and what can be done with it.
export function SitePhotoCard({ projectId, photo, rooms }: { projectId: string; photo: SitePhotoView; rooms: Room[] }) {
  const router = useRouter();
  const [tag, setTag] = useState(photo.tag);
  const [roomId, setRoomId] = useState(photo.roomId);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const label = photo.caption ?? (tag === "exterior" ? "Outside" : (rooms.find((r) => r.id === roomId)?.name ?? "Inside"));

  async function save(next: { tag: "exterior" | "interior"; roomId: string | null }) {
    setTag(next.tag);
    setRoomId(next.roomId);
    const result = await updateSitePhoto(projectId, photo.id, next).catch(() => null);
    if (!result?.ok) return void toast.error(result?.formError ?? "That change was not saved. Try again.");
    router.refresh();
  }

  return (
    <li className="grid content-start gap-2">
      <a href={`/api/site-photos/${photo.id}/image`} target="_blank" rel="noreferrer noopener" className="block overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10">
        {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
        <img src={`/api/site-photos/${photo.id}/image`} alt={label} loading="lazy" decoding="async" className="aspect-[4/3] w-full object-cover" />
      </a>
      <div className="grid grid-cols-2 gap-2">
        <select aria-label={`Tag for ${label}`} value={tag} onChange={(e) => save({ tag: e.target.value as "exterior" | "interior", roomId: e.target.value === "interior" ? roomId : null })} className={selectClass}>
          <option value="exterior">Exterior</option>
          <option value="interior">Interior</option>
        </select>
        {tag === "interior" ? (
          <select aria-label={`Room for ${label}`} value={roomId ?? ""} onChange={(e) => save({ tag, roomId: e.target.value || null })} className={selectClass}>
            <option value="">No Room</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        ) : (
          <span />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {photo.inInspiration ? (
            <span className={quiet}>In Inspiration</span>
          ) : (
            <button
              type="button"
              className={cn(textAction, "text-[13px]")}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const result = await sitePhotoToInspiration(projectId, photo.id).catch(() => null);
                setBusy(false);
                if (!result?.ok) return void toast.error(result?.formError ?? "That photo could not be added to Inspiration. Try again.");
                toast.success("Added to Inspiration");
                router.refresh();
              }}
            >
              {busy ? "Adding" : "Use as Inspiration"}
            </button>
          )}
          <ShopThisPhoto projectId={projectId} source="site_photo" id={photo.id} />
          {tag === "interior" && roomId ? (
            <Link href={`/projects/${projectId}/renders?room=${roomId}&photo=${photo.id}`} className={cn(textAction, "text-[13px]")}>
              Start a Render
            </Link>
          ) : null}
        </div>
        {confirming ? (
          <span className="flex items-center gap-3 text-[13px]">
            <button
              type="button"
              className="font-medium text-destructive underline underline-offset-4"
              onClick={async () => {
                const result = await deleteSitePhoto(projectId, photo.id).catch(() => null);
                if (!result?.ok) return void toast.error("The photo could not be deleted. Try again.");
                toast.success("Photo deleted");
                router.refresh();
              }}
            >
              Delete
            </button>
            <button type="button" className="underline underline-offset-4" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </span>
        ) : (
          <button type="button" className={iconActionDanger} title="Delete this photo" aria-label={`Delete ${label}`} onClick={() => setConfirming(true)}>
            <Trash2 aria-hidden className="size-4" strokeWidth={1.8} />
          </button>
        )}
      </div>
    </li>
  );
}
