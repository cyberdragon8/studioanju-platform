"use client";

import { ChevronDown, Download } from "lucide-react";
import { useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { pdfColumnLabels, pdfColumns, type PdfColumn } from "@/lib/schedules/build";
import { scheduleTypeLabels, scheduleTypes, type ScheduleType } from "@/lib/selection/schedule-types";
import { cn } from "@/lib/utils";

const tick = "flex min-h-9 items-center gap-2.5 px-2 text-[13px] pointer-coarse:min-h-11";
const box = "size-4 shrink-0 accent-foreground";

/**
 * The schedule as a PDF in its three copies, or as an Excel file, for the whole project or one room. The options
 * choose which schedule, whether there is a cover page, whether client prices show, and which columns are included.
 */
export function DownloadSchedule({ projectId, room, canSeeCosts, size = "default" }: { projectId: string; room?: { id: string; name: string }; canSeeCosts: boolean; size?: "default" | "sm" }) {
  const [suppliers, setSuppliers] = useState(false);
  const [cover, setCover] = useState(true);
  const [prices, setPrices] = useState(true);
  const [type, setType] = useState<ScheduleType | "all">("all");
  const [columns, setColumns] = useState<PdfColumn[]>([...pdfColumns]);
  const allColumns = columns.length === pdfColumns.length;
  const shared = `${room ? `&room=${room.id}` : ""}${type === "all" ? "" : `&type=${type}`}${cover ? "&cover=1" : ""}${allColumns ? "" : `&cols=${columns.join(",")}`}`;
  const href = (copy: "client" | "studio" | "trade", extra = "") => `/api/projects/${projectId}/schedule-pdf?copy=${copy}${shared}${extra}`;
  const noPrices = prices ? "" : "&prices=0";
  const copies = [
    { copy: "client" as const, name: "Client Copy", text: `${prices ? "Client prices" : "No prices"}${suppliers ? " and supplier names" : ""}. No trade cost or margin${suppliers ? "" : ", and no supplier names"}.`, href: href("client", `${suppliers ? "&suppliers=1" : ""}${noPrices}`) },
    ...(canSeeCosts ? [{ copy: "studio" as const, name: "Studio Copy", text: "Everything, including trade cost and margin. Keep it in the studio.", href: href("studio", noPrices) }] : []),
    { copy: "trade" as const, name: "Trade Copy", text: "Sizes, materials and finishes for builders and trades. No prices.", href: href("trade") },
  ];
  const label = room ? `Download ${room.name} Schedule` : "Download Schedule";
  return (
    <Popover>
      <PopoverTrigger className={cn(buttonVariants({ variant: "outline", size: size === "sm" ? "sm" : "default" }), "h-11 pointer-fine:h-10")} aria-label={label}>
        <Download aria-hidden />
        {size === "sm" ? "Schedule" : "Download Schedule"}
        <ChevronDown aria-hidden className="opacity-60" />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="max-h-[min(40rem,80dvh)] w-[min(22rem,calc(100vw-2rem))] gap-1 overflow-y-auto p-2">
        <PopoverTitle className="px-2 pt-1 font-heading text-[1.2rem] font-normal leading-tight">{room ? `${room.name} Schedule` : "Download the Schedule"}</PopoverTitle>
        <ul className="grid gap-1">
          {copies.map((c) => (
            <li key={c.copy}>
              <a href={c.href} rel="noreferrer noopener" download className="grid min-h-11 gap-0.5 rounded-md px-2 py-2 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                <span className="text-sm font-medium">{c.name}</span>
                <span className="text-[13px] leading-snug text-muted-foreground">{c.text}</span>
              </a>
            </li>
          ))}
          {room ? null : (
            <li>
              <a href={`/api/projects/${projectId}/schedule-xlsx${type === "all" ? "" : `?type=${type}`}`} download className="grid min-h-11 gap-0.5 rounded-md px-2 py-2 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                <span className="text-sm font-medium">Excel Workbook</span>
                <span className="text-[13px] leading-snug text-muted-foreground">A summary sheet and one sheet for each room, with supplier names and every specification field{canSeeCosts ? ", trade cost and margin" : ""}. For the studio. Give clients the Client Copy.</span>
              </a>
            </li>
          )}
        </ul>

        <fieldset className="mt-1 grid border-t border-border/70 pt-2">
          <legend className="sr-only">Options</legend>
          <label className="grid gap-1 px-2 pb-1 text-[13px]">
            <span className="font-medium">Schedule</span>
            <select value={type} onChange={(e) => setType(e.target.value as ScheduleType | "all")} className="h-9 rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11">
              <option value="all">All Schedules</option>
              {scheduleTypes.map((t) => (
                <option key={t} value={t}>
                  {scheduleTypeLabels[t]}
                </option>
              ))}
            </select>
          </label>
          <label className={tick}>
            <input type="checkbox" className={box} checked={cover} onChange={(e) => setCover(e.target.checked)} />
            Start with a cover page
          </label>
          <label className={tick}>
            <input type="checkbox" className={box} checked={prices} onChange={(e) => setPrices(e.target.checked)} />
            Show client prices
          </label>
          <label className={tick}>
            <input type="checkbox" className={box} checked={suppliers} onChange={(e) => setSuppliers(e.target.checked)} />
            Show supplier names on the Client Copy
          </label>
        </fieldset>
        <fieldset className="grid border-t border-border/70 pt-2">
          <legend className="px-2 text-[13px] font-medium">Columns in the PDF</legend>
          <div className="grid grid-cols-2">
            {pdfColumns.map((c) => (
              <label key={c} className={tick}>
                <input type="checkbox" className={box} checked={columns.includes(c)} onChange={() => setColumns((list) => (list.includes(c) ? list.filter((x) => x !== c) : pdfColumns.filter((x) => x === c || list.includes(x))))} />
                {pdfColumnLabels[c]}
              </label>
            ))}
          </div>
        </fieldset>
      </PopoverContent>
    </Popover>
  );
}
