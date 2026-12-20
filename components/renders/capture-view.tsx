"use client";

import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { getUploadPrefix } from "@/app/(app)/projects/actions";
import { createRender } from "@/app/(app)/projects/render-actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { CaptureProvider, useCapture } from "@/components/plans/capture-context";
import { Button } from "@/components/ui/button";

// Wraps the 3D view. Takes a picture of exactly what is on screen, drawn again at high resolution, and uses it as
// the starting image for a render.
export function CaptureView(props: { projectId: string; rooms: { id: string; name: string }[]; children: ReactNode }) {
  return (
    <CaptureProvider>
      <CapturePanel {...props} />
    </CaptureProvider>
  );
}

function CapturePanel({ projectId, rooms, children }: { projectId: string; rooms: { id: string; name: string }[]; children: ReactNode }) {
  const router = useRouter();
  const highResolution = useCapture();
  const holder = useRef<HTMLDivElement>(null);
  const roomField = useId();
  const [roomId, setRoomId] = useState(rooms.length === 1 ? rooms[0].id : "");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  async function capture() {
    setError(null);
    if (!roomId) return setError("Choose which room this view shows");
    const canvas = holder.current?.querySelector("canvas");
    if (!canvas) return setError("The 3D view is still loading. Try again in a moment.");
    try {
      setProgress("Capturing");
      const sharp = highResolution?.get();
      const picture = sharp ? await sharp(2560) : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!picture || picture.size < 1000) return setError("The view could not be captured. Try again.");
      const target = await getUploadPrefix(projectId);
      if (!target.ok) return setError(target.formError);
      setProgress("Uploading");
      const blob = await upload(`${target.uploadPrefix}renders/view.png`, picture, { access: "private", handleUploadUrl: "/api/uploads", clientPayload: `${projectId}|image`, contentType: "image/png" });
      setProgress("Starting");
      const result = await createRender(projectId, { roomId, notes: "", base: { kind: "view", pathname: blob.pathname } });
      if (!result.ok) return setError("formError" in result ? result.formError : "Choose a room and try again.");
      toast.success("Render started");
      router.push(`/projects/${projectId}/renders/${result.renderId}`);
      router.refresh();
    } catch {
      setError("That did not work. Check your connection and try again.");
    } finally {
      setProgress(null);
    }
  }

  return (
    <div>
      <div ref={holder}>{children}</div>
      {rooms.length ? (
        <div className="mt-5 max-w-3xl rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <h2 className="flex items-center gap-2 text-base leading-tight">
            Turn This View Into a Render <HelpTip tip="render.fromView" />
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Stand in the room, turn to the angle you want, then capture it. The render keeps this room shape and camera position.</p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="grid gap-1">
              <label htmlFor={roomField} className="text-sm font-medium">
                This View Shows
              </label>
              <select id={roomField} value={roomId} onChange={(e) => setRoomId(e.target.value)} aria-invalid={error && !roomId ? true : undefined} className="h-10 min-w-48 rounded-md border border-input bg-card px-3 text-sm aria-invalid:border-destructive pointer-coarse:h-11">
                <option value="" disabled>
                  Choose a room
                </option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <Button type="button" onClick={capture} disabled={progress !== null}>
              {progress ?? "Use This View for a Render"}
            </Button>
          </div>
          <div className="mt-2">
            <FormError message={error} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
