"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { deleteItem, updateItem } from "@/app/(app)/projects/inspiration-actions";
import { ImageCardActions, type ImageCardAction } from "@/components/ui/image-card-actions";

const extension = (contentType: string) => (contentType.split("/")[1] ?? "jpg").replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "");

/**
 * The quick buttons over an inspiration picture or a room photo: View, Delete, and in More: Edit, Move to Room,
 * Use in Style Profile, Download, and for a room photo, Make Render From This.
 */
export function InspirationCardActions({
  projectId,
  item,
  name,
  rooms,
}: {
  projectId: string;
  item: { id: string; roomId: string | null; note: string | null; onMoodboard: boolean; source: string; contentType: string };
  name: string;
  rooms: { id: string; name: string }[];
}) {
  const router = useRouter();
  const base = `/projects/${projectId}/inspiration`;
  const src = `/api/inspiration/${item.id}/image`;
  const isPhoto = item.source === "photo";
  const roomQuery = item.roomId ? `?room=${item.roomId}` : "";

  const actions: ImageCardAction[] = [
    { kind: "view", image: { src, alt: name } },
    {
      kind: "delete",
      confirm: {
        message: isPhoto ? "Delete this room photo? This cannot be undone." : "Delete this picture? This cannot be undone.",
        onConfirm: async () => {
          const result = await deleteItem(projectId, item.id).catch(() => null);
          if (!result?.ok) return void toast.error("The picture could not be deleted. Try again.");
          toast.success("Picture deleted");
          router.refresh();
        },
      },
    },
    { kind: "edit", href: `${base}/${item.id}` },
    {
      kind: "move",
      rooms,
      currentRoomId: item.roomId ?? "",
      onMove: async (roomId) => {
        const result = await updateItem(projectId, item.id, { note: item.note ?? "", roomId, onMoodboard: item.onMoodboard }).catch(() => null);
        if (!result?.ok) return void toast.error("The picture could not be moved. Try again.");
        toast.success(`Moved to ${rooms.find((r) => r.id === roomId)?.name ?? "the Whole Project"}`);
        router.refresh();
      },
    },
    { kind: "style", href: `${base}${roomQuery}#style-profile` },
    { kind: "download", href: src, download: `${name.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "picture"}.${extension(item.contentType)}` },
  ];
  // A render can start from a photo of the room as it is today, so room photos filed under a room offer it.
  if (isPhoto && item.roomId) actions.push({ kind: "render", href: `/projects/${projectId}/renders?room=${item.roomId}&photo=${item.id}` });

  return <ImageCardActions context={isPhoto ? "roomPhoto" : "inspiration"} name={name} actions={actions} />;
}
