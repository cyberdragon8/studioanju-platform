import { get } from "@vercel/blob";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { getProject } from "@/lib/projects/queries";
import { photoTourReady } from "@/lib/tour/ready";
import { getTour, listTourRooms, loadTourView } from "@/lib/tour/queries";
import { storeZip, zipName } from "@/lib/tour/zip";

// Download on the Photo Tour page: every made room's 360 degree picture in one zip, named by room, for studio
// members only. The pictures are standard 2:1 panoramas, so they open in any 360 viewer.
export async function GET(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await getContext();
  const { projectId } = await params;
  if (!ctx || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage") || !z.uuid().safeParse(projectId).success) return new Response("Not found", { status: 404 });
  if (!(await photoTourReady())) return new Response("Not found", { status: 404 });
  const found = await getProject(ctx.studio.id, projectId);
  const tour = found ? await getTour(ctx.studio.id, projectId) : null;
  if (!found || !tour) return new Response("Not found", { status: 404 });
  const [rows, view] = await Promise.all([listTourRooms(ctx.studio.id, tour.id), loadTourView(ctx.studio.id, projectId, (row) => row.id)]);
  if (!view) return new Response("Not found", { status: 404 });
  const used = new Set<string>();
  const files: { name: string; data: Uint8Array }[] = [];
  // In the order the tour walks, so the files read like the tour.
  for (const room of view.rooms) {
    const row = rows.find((r) => r.id === room.src);
    if (!row?.resultPathname) continue;
    const file = await get(row.resultPathname, { access: "private" }).catch(() => null);
    if (!file || file.statusCode !== 200) continue;
    files.push({ name: zipName(`${String(files.length + 1).padStart(2, "0")} ${room.name}`, used), data: new Uint8Array(await new Response(file.stream).arrayBuffer()) });
  }
  if (!files.length) return new Response("Not found", { status: 404 });
  const name = zipName(`${found.project.name} Photo Tour`, new Set(), "zip");
  return new Response(new Uint8Array(storeZip(files)), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
