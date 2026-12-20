"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { importSchedule } from "@/app/(app)/projects/[projectId]/schedule/actions";
import { FormError, genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney } from "@/lib/pricing/money";
import { clashingCodes, emptyMapping, findHeaderRow, guessMapping, importFieldLabels, importFields, importSummary, MAX_IMPORT_ROWS, readRows, roomsInFile, type ImportField, type Mapping } from "@/lib/selection/import";
import { scheduleTypeLabels, scheduleTypes, type ScheduleType } from "@/lib/selection/schedule-types";
import { cn } from "@/lib/utils";
import { quietLink } from "./bits";

type FileData = { fileName: string; rows: string[][]; truncated: boolean };
type Done = { imported: number; roomsCreated: number; matched: number; skipped: number };

const select = "h-11 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const step = "rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-7";
const heading = "font-heading text-[1.5rem] leading-tight";
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}`;

/**
 * Brings a schedule in from Excel or CSV in four steps on one page: choose the file, say which column is which
 * (guessed from the headings), check the rows and choose which new rooms to create, then import.
 */
export function ImportWizard({ projectId, rooms, codes }: { projectId: string; rooms: { id: string; name: string }[]; codes: (string | null)[] }) {
  const ids = useId();
  const [file, setFile] = useState<FileData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [mapping, setMapping] = useState<Mapping>(emptyMapping);
  const [defaultRoom, setDefaultRoom] = useState("");
  const [defaultType, setDefaultType] = useState<ScheduleType>("ffe");
  const [skipRooms, setSkipRooms] = useState<string[]>([]);
  const [matchProducts, setMatchProducts] = useState(true);
  const [selectMatched, setSelectMatched] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  async function read(form: HTMLFormElement) {
    setError(null);
    const chosen = new FormData(form).get("file");
    if (!(chosen instanceof File) || !chosen.size) return setError("Choose an Excel or CSV file first.");
    setBusy(true);
    const response = await fetch(`/api/projects/${projectId}/schedule-import`, { method: "POST", body: new FormData(form) }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as ({ ok: true } & FileData) | { ok: false; error: string } | null;
    setBusy(false);
    if (!body) return setError(genericFailure);
    if (!body.ok) return setError(body.error);
    const header = findHeaderRow(body.rows);
    setFile({ fileName: body.fileName, rows: body.rows, truncated: body.truncated });
    setHeaderRow(header);
    setMapping(guessMapping(body.rows[header] ?? []));
    setSkipRooms([]);
    setDone(null);
  }

  const headers = file?.rows[headerRow] ?? [];
  const rows = useMemo(() => (file ? readRows(file.rows, mapping, { headerRow, defaultRoom: defaultRoom.trim(), defaultType }) : []), [file, mapping, headerRow, defaultRoom, defaultType]);
  const summary = importSummary(rows);
  const fileRooms = useMemo(() => roomsInFile(rows, rooms), [rows, rooms]);
  const clashes = useMemo(() => clashingCodes(rows, codes), [rows, codes]);
  const skipped = new Set(skipRooms.map((n) => n.toLowerCase()));
  const willImport = rows.filter((r) => r.errors.length === 0 && (fileRooms.find((f) => f.name.toLowerCase() === r.room.toLowerCase())?.existingId || !skipped.has(r.room.toLowerCase())));
  const sample = (column: number | null) => (column == null || !file ? "" : (file.rows.slice(headerRow + 1).find((r) => (r[column] ?? "").trim())?.[column] ?? ""));

  async function run() {
    if (!file) return;
    setError(null);
    setBusy(true);
    const result = await importSchedule(projectId, { rows: file.rows, headerRow, mapping, defaultRoom: defaultRoom.trim(), defaultType, createRooms: fileRooms.filter((r) => !r.existingId && !skipped.has(r.name.toLowerCase())).map((r) => r.name), matchProducts, selectMatched: matchProducts && selectMatched }).catch(() => null);
    setBusy(false);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError(result.formError);
    setDone(result);
  }

  if (done) {
    return (
      <section aria-label="Import finished" className={step}>
        <h2 className={heading}>Import Finished</h2>
        <p role="status" className="mt-2 leading-relaxed">
          {plural(done.imported, "item was", "items were")} added to the schedule
          {done.roomsCreated ? `, and ${plural(done.roomsCreated, "room was", "rooms were")} created` : ""}.{done.matched ? ` ${plural(done.matched, "item was", "items were")} matched to a product in your catalogue.` : ""}
          {done.skipped ? ` ${plural(done.skipped, "row was", "rows were")} left out.` : ""}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Link href={`/projects/${projectId}/schedule`} className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground">
            Open Selections
          </Link>
          <button
            type="button"
            className={quietLink}
            onClick={() => {
              setDone(null);
              setFile(null);
            }}
          >
            Import Another File
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <section aria-label="Choose a file" className={step}>
        <h2 className={heading}>1. Choose the File</h2>
        <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">An Excel file ending in .xlsx or a CSV file, with headings in the first row and one item on each row. Up to {MAX_IMPORT_ROWS.toLocaleString("en-AU")} rows.</p>
        <form
          aria-label="Choose the file"
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void read(e.currentTarget);
          }}
        >
          <div className="grid min-w-64 flex-1 gap-1.5">
            <Label htmlFor={`${ids}-file`}>Schedule File</Label>
            <Input id={`${ids}-file`} name="file" type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="h-11 bg-card py-2" />
          </div>
          <Button type="submit" className="h-11" disabled={busy}>
            {busy && !file ? "Reading" : file ? "Read Another File" : "Read This File"}
          </Button>
        </form>
        {file ? (
          <p role="status" className="mt-3 text-sm text-muted-foreground">
            Read {file.fileName}: {plural(file.rows.length - headerRow - 1, "row", "rows")} under the headings.{file.truncated ? ` Only the first ${MAX_IMPORT_ROWS.toLocaleString("en-AU")} rows were read.` : ""}
          </p>
        ) : null}
        {!file ? <FormError message={error} /> : null}
      </section>

      {file ? (
        <>
          <section aria-label="Match the columns" className={step}>
            <h2 className={heading}>2. Match the Columns</h2>
            <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">Each one is guessed from your headings. Change any that are wrong. Only Item is needed.</p>
            <div className="mt-4 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {importFields.map((field: ImportField) => (
                <div key={field} className="grid gap-1">
                  <Label htmlFor={`${ids}-${field}`}>{importFieldLabels[field]}</Label>
                  <select id={`${ids}-${field}`} className={select} value={mapping[field] ?? ""} onChange={(e) => setMapping((m) => ({ ...m, [field]: e.target.value === "" ? null : Number(e.target.value) }))}>
                    <option value="">Not in the file</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h.trim() || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                  <p className="min-h-[1.125rem] truncate text-[13px] text-muted-foreground">{mapping[field] == null ? "" : sample(mapping[field]) ? `For example, ${sample(mapping[field])}` : "No values in this column"}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 grid gap-x-5 gap-y-3 border-t border-border/70 pt-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="grid gap-1">
                <Label htmlFor={`${ids}-room`}>Room for Rows Without One</Label>
                <Input id={`${ids}-room`} list={`${ids}-rooms`} value={defaultRoom} maxLength={60} onChange={(e) => setDefaultRoom(e.target.value)} placeholder="For example, Whole House" className="bg-card" autoComplete="off" />
                <datalist id={`${ids}-rooms`}>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.name} />
                  ))}
                </datalist>
              </div>
              <div className="grid gap-1">
                <Label htmlFor={`${ids}-type`}>Schedule for Rows Without One</Label>
                <select id={`${ids}-type`} className={select} value={defaultType} onChange={(e) => setDefaultType(e.target.value as ScheduleType)}>
                  {scheduleTypes.map((t) => (
                    <option key={t} value={t}>
                      {scheduleTypeLabels[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <Label htmlFor={`${ids}-header`}>Headings Are on Row</Label>
                <select
                  id={`${ids}-header`}
                  className={select}
                  value={headerRow}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setHeaderRow(next);
                    setMapping(guessMapping(file.rows[next] ?? []));
                  }}
                >
                  {file.rows.slice(0, 10).map((r, i) => (
                    <option key={i} value={i}>
                      Row {i + 1}: {r.filter(Boolean).slice(0, 3).join(", ").slice(0, 40)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <section aria-label="Check the rows" className={step}>
            <h2 className={heading}>3. Check the Rows</h2>
            <p role="status" className="mt-1.5 text-[15px] leading-relaxed">
              {plural(summary.ready, "row is", "rows are")} ready to import
              {summary.flagged ? `, ${summary.flagged} with something put right` : ""}
              {summary.skipped ? `. ${plural(summary.skipped, "row", "rows")} cannot be imported and will be left out` : ""}.
              {clashes.size ? ` ${plural(clashes.size, "document code is", "document codes are")} used more than once: ${[...clashes].slice(0, 6).join(", ")}.` : ""}
            </p>

            {fileRooms.length ? (
              <fieldset className="mt-4">
                <legend className="text-sm font-semibold">Rooms</legend>
                <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                  {fileRooms.map((r) => (
                    <li key={r.name}>
                      {r.existingId ? (
                        <p className="flex min-h-9 items-center text-sm pointer-coarse:min-h-11">
                          {r.name}: already on the project, {plural(r.rows, "row", "rows")}
                        </p>
                      ) : (
                        <label className="flex min-h-9 items-center gap-3 text-sm pointer-coarse:min-h-11">
                          <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={!skipped.has(r.name.toLowerCase())} onChange={() => setSkipRooms((list) => (list.includes(r.name) ? list.filter((n) => n !== r.name) : [...list, r.name]))} />
                          <span>
                            Create {r.name}, {plural(r.rows, "row", "rows")}
                          </span>
                        </label>
                      )}
                    </li>
                  ))}
                </ul>
              </fieldset>
            ) : null}

            <fieldset className="mt-4 grid gap-1">
              <legend className="text-sm font-semibold">Products</legend>
              <label className="flex min-h-9 items-center gap-3 text-sm pointer-coarse:min-h-11">
                <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={matchProducts} onChange={(e) => setMatchProducts(e.target.checked)} />
                Match rows to products in the catalogue by supplier code, then by product name
              </label>
              <label className={cn("flex min-h-9 items-center gap-3 text-sm pointer-coarse:min-h-11", !matchProducts && "opacity-50")}>
                <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={matchProducts && selectMatched} disabled={!matchProducts} onChange={(e) => setSelectMatched(e.target.checked)} />
                Select the matched product for each item
              </label>
            </fieldset>

            <div className="mt-5 max-h-[28rem] overflow-auto rounded-xl ring-1 ring-foreground/[0.08]" data-scroll-x>
              <table className="w-full min-w-[46rem] text-sm">
                <caption className="sr-only">Rows read from the file</caption>
                <thead className="sticky top-0 bg-card text-left text-[0.8125rem] font-medium text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Row
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Room
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Item
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Code
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Qty
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Price
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Product
                    </th>
                    <th scope="col" className="px-3 py-2">
                      To Check
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 200).map((r) => (
                    <tr key={r.line} className={cn("border-t border-border/60 align-top", r.errors.length && "text-muted-foreground")}>
                      <td className="px-3 py-2">{r.line}</td>
                      <td className="px-3 py-2">{r.room}</td>
                      <td className="px-3 py-2 font-medium">{r.item}</td>
                      <td className={cn("px-3 py-2 whitespace-nowrap", r.code && clashes.has(r.code) && "font-medium text-destructive")}>{r.code}</td>
                      <td className="px-3 py-2 text-right">{r.quantity}</td>
                      <td className="px-3 py-2 text-right">{r.clientPriceCents == null ? "" : formatMoney(r.clientPriceCents)}</td>
                      <td className="px-3 py-2">{[r.product, r.supplier, r.sku].filter(Boolean).join(", ")}</td>
                      <td className="px-3 py-2">
                        {r.errors.length ? <span className="font-medium text-destructive">Left out: {r.errors.join(", ")}</span> : null}
                        {r.warnings.map((w) => (
                          <span key={w} className="block text-[13px]">
                            {w}
                          </span>
                        ))}
                        {r.code && clashes.has(r.code) && !r.errors.length ? <span className="block text-[13px] text-destructive">Code used more than once</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 200 ? <p className="mt-2 text-[13px] text-muted-foreground">Showing the first 200 of {rows.length.toLocaleString("en-AU")} rows. Every ready row is imported.</p> : null}
          </section>

          <section aria-label="Import" className={step}>
            <h2 className={heading}>4. Import</h2>
            <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">Items are added to the rooms above. Items without a document code are given the next one. Nothing already on the schedule is changed.</p>
            <FormError message={error} />
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <Button type="button" size="lg" disabled={busy || willImport.length === 0 || mapping.item == null} onClick={run}>
                {busy ? "Importing" : `Import ${plural(willImport.length, "Item", "Items")}`}
              </Button>
              <Link href={`/projects/${projectId}/schedule`} className={quietLink}>
                Cancel
              </Link>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
