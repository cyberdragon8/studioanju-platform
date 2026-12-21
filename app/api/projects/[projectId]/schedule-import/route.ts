import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { parseCsv } from "@/lib/catalogue/csv";
import { getProject } from "@/lib/projects/queries";
import { readWorkbook } from "@/lib/selection/export-xlsx";
import { MAX_IMPORT_ROWS } from "@/lib/selection/import";
import { safeError } from "@/lib/log/safe-error";

const MAX_BYTES = 4 * 1024 * 1024;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const refuse = (error: string, status = 400) => json({ ok: false, error }, status);

// Reads an uploaded Excel or CSV schedule and hands back its rows as text, for the import screen to map and check.
// Nothing is saved here. Only the studio team, and only for a project in their studio.
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await getContext();
  const { projectId } = await params;
  if (!ctx || ctx.role === "client" || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage") || !z.uuid().safeParse(projectId).success) return refuse("Not found", 404);
  // A browser form on another site cannot post here.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host && origin !== process.env.BETTER_AUTH_URL) return refuse("Not found", 404);
  if (!(await getProject(ctx.studio.id, projectId))) return refuse("Not found", 404);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) return refuse("Choose an Excel or CSV file first.");
  if (file.size > MAX_BYTES) return refuse("That file is larger than 4 MB. Remove any pictures from the spreadsheet, or save it as CSV, and try again.");
  const name = file.name.toLowerCase();
  try {
    let rows: string[][];
    if (name.endsWith(".csv") || file.type === "text/csv") rows = parseCsv(await file.text()).map((row) => row.map((cell) => cell.trim()));
    else if (name.endsWith(".xlsx")) rows = await readWorkbook(await file.arrayBuffer(), MAX_IMPORT_ROWS + 20);
    else return refuse("Choose an Excel file ending in .xlsx or a CSV file. Older .xls files need saving as .xlsx first.");
    if (rows.length < 2) return refuse("That file has no rows under its headings.");
    const width = Math.min(60, Math.max(...rows.map((r) => r.length)));
    const trimmed = rows.slice(0, MAX_IMPORT_ROWS + 20).map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? "").slice(0, 500)));
    return json({ ok: true, fileName: file.name.slice(0, 120), rows: trimmed, truncated: rows.length > MAX_IMPORT_ROWS + 20 });
  } catch (error) {
    console.error("Reading a schedule file failed", safeError(error));
    return refuse("That file could not be read. Check it opens in Excel, or save it as CSV, and try again.");
  }
}
