"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import { deleteSample, moveSample, setSampleDueBack } from "@/app/(app)/finishes/actions";
import { saveLibrarySample } from "@/app/(app)/finishes/library-actions";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { Pill } from "@/components/ui/panel";
import type { SampleCard } from "@/lib/finishes/queries";
import { canMoveSample, dueBackState, nextSampleStatus, previousSampleStatus, sampleStatuses, sampleStatusLabels, type SampleStatus } from "@/lib/finishes/samples";
import { cn } from "@/lib/utils";
import { Swatch } from "./swatch";

const dateText = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Brisbane" });
const dayText = (day: string) => dateText.format(new Date(`${day}T12:00:00+10:00`));
export const sampleTitle = (s: Pick<SampleCard, "finishName" | "productName" | "description">) => s.finishName ?? s.productName ?? s.description;

function DueBack({ sample, today }: { sample: SampleCard; today: string }) {
  const state = dueBackState(sample.status, sample.dueBackOn, today);
  if (!sample.dueBackOn || sample.status === "returned") return null;
  if (state === "overdue") return <Pill tone="warn">Overdue, Due Back {dayText(sample.dueBackOn)}</Pill>;
  if (state === "soon") return <Pill tone="brand">Due Back {dayText(sample.dueBackOn)}</Pill>;
  return <Pill>Due Back {dayText(sample.dueBackOn)}</Pill>;
}

function DueBackField({ sample, onSaved }: { sample: SampleCard; onSaved: () => void }) {
  const id = useId();
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        Due Back By
      </label>
      <input
        id={id}
        type="date"
        defaultValue={sample.dueBackOn ?? ""}
        className="h-11 w-full rounded-md border border-input bg-card px-3 text-sm"
        onChange={async (e) => {
          const result = await setSampleDueBack(sample.id, e.target.value).catch(() => null);
          if (!result?.ok) return void toast.error(result?.formError ?? "That date did not save. Try again.");
          onSaved();
        }}
      />
    </div>
  );
}

/** The samples board. Each sample moves between columns with buttons, or by dragging on a desktop. */
export function SampleBoard({ samples, today }: { samples: SampleCard[]; today: string }) {
  const router = useRouter();
  // Moves show straight away and are put back if the server refuses them.
  const [moved, setMoved] = useState<Record<string, SampleStatus>>({});
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<SampleStatus | null>(null);
  const statusOf = (s: SampleCard) => moved[s.id] ?? s.status;

  async function move(sample: SampleCard, to: SampleStatus) {
    const from = statusOf(sample);
    if (!canMoveSample(from, to)) return void toast.error("A sample can move forward, or back one step at a time.");
    setMoved((m) => ({ ...m, [sample.id]: to }));
    const result = await moveSample(sample.id, to).catch(() => null);
    if (!result?.ok) {
      setMoved((m) => ({ ...m, [sample.id]: from }));
      return void toast.error(result?.formError ?? "That did not move. Check your connection and try again.");
    }
    toast.success(`${sampleTitle(sample)} moved to ${sampleStatusLabels[to]}`);
    router.refresh();
  }

  const due = samples.filter((s) => dueBackState(statusOf(s), s.dueBackOn, today));

  return (
    <>
      {due.length ? (
        <section aria-label="Due back" className="rise mb-8 rounded-2xl bg-brand/10 px-5 py-4 sm:px-6">
          <h2 className="text-base">Due Back to Suppliers</h2>
          <ul className="mt-2 grid gap-1 text-sm">
            {due.map((s) => (
              <li key={s.id}>
                <span className="font-medium">{sampleTitle(s)}</span>
                {s.supplierName ? ` to ${s.supplierName}` : ""}, {dueBackState(statusOf(s), s.dueBackOn, today) === "overdue" ? "overdue since" : "due"} {dayText(s.dueBackOn!)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {sampleStatuses.map((status) => {
          const column = samples.filter((s) => statusOf(s) === status);
          const dragged = dragging ? samples.find((s) => s.id === dragging) : null;
          const accepts = dragged ? canMoveSample(statusOf(dragged), status) : false;
          return (
            <section
              key={status}
              aria-label={`${sampleStatusLabels[status]} samples`}
              className={cn("flex min-h-40 flex-col rounded-2xl bg-muted/50 p-3 ring-1 ring-foreground/[0.05] transition-colors", over === status && accepts && "bg-brand/10 ring-brand/40")}
              onDragOver={(e) => {
                if (!accepts) return;
                e.preventDefault();
                setOver(status);
              }}
              onDragLeave={() => setOver((o) => (o === status ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                if (dragged && accepts) void move(dragged, status);
              }}
            >
              <h2 className="flex items-baseline justify-between px-2 pt-1 pb-3 text-base">
                {sampleStatusLabels[status]}
                <span className="font-sans text-sm text-muted-foreground">{column.length}</span>
              </h2>
              <ul className="grid gap-3">
                {column.map((s) => {
                  const next = nextSampleStatus(status);
                  const back = previousSampleStatus(status);
                  const title = sampleTitle(s);
                  return (
                    <li
                      key={s.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", s.id);
                        setDragging(s.id);
                      }}
                      onDragEnd={() => {
                        setDragging(null);
                        setOver(null);
                      }}
                      aria-label={title}
                      className={cn("grid gap-3 rounded-xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] pointer-fine:cursor-grab", dragging === s.id && "opacity-60")}
                    >
                      <div className="flex items-start gap-3">
                        {s.finishSwatch ? (
                          <span className="w-12 shrink-0 overflow-hidden rounded-lg">
                            <Swatch colourHex={s.finishSwatch.colourHex} imageSrc={s.finishSwatch.imageSrc} />
                          </span>
                        ) : null}
                        <div className="min-w-0">
                          <p className="font-medium leading-snug">{title}</p>
                          <p className="mt-0.5 text-sm text-muted-foreground">
                            {s.quantity > 1 ? `${s.quantity} x ` : ""}
                            {s.description}
                          </p>
                        </div>
                      </div>
                      <div className="grid gap-0.5 text-sm text-muted-foreground">
                        {s.supplierName ? <p>From {s.supplierName}</p> : null}
                        {s.projectId && s.projectName ? (
                          <p>
                            For{" "}
                            <Link href={`/projects/${s.projectId}`} className="underline underline-offset-4 hover:text-foreground">
                              {s.projectName}
                            </Link>
                          </p>
                        ) : null}
                        <p>Requested {dateText.format(s.requestedAt)}</p>
                        {s.arrivedAt && status !== "requested" && status !== "ordered" ? <p>Arrived {dateText.format(s.arrivedAt)}</p> : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <DueBack sample={{ ...s, status }} today={today} />
                      </div>
                      {status === "arrived" ? <DueBackField sample={s} onSaved={() => router.refresh()} /> : null}
                      {s.notes ? <p className="text-sm leading-relaxed whitespace-pre-line">{s.notes}</p> : null}
                      <div className="flex flex-wrap gap-2">
                        {next ? (
                          <Button type="button" size="sm" className="pointer-coarse:h-11" aria-label={`Move ${title} to ${sampleStatusLabels[next]}`} onClick={() => move(s, next)}>
                            Mark {sampleStatusLabels[next]}
                          </Button>
                        ) : null}
                        {back ? (
                          <Button type="button" size="sm" variant="outline" className="pointer-coarse:h-11" aria-label={`Move ${title} back to ${sampleStatusLabels[back]}`} onClick={() => move(s, back)}>
                            Back to {sampleStatusLabels[back]}
                          </Button>
                        ) : null}
                      </div>
                      {status === "arrived" ? (
                        // An arrived sample can be put in the Sample Library, where it is tracked in and out of the studio.
                        <button
                          type="button"
                          className="inline-flex items-center justify-self-start text-sm underline underline-offset-4 pointer-coarse:min-h-11"
                          aria-label={`Add ${title} to the Sample Library`}
                          onClick={async () => {
                            const result = await saveLibrarySample(null, { name: title.slice(0, 160), label: "", finishId: "", notes: "" }, { requestId: s.id }).catch(() => null);
                            if (!result?.ok) return void toast.error("That did not save. Try again.");
                            toast.success("Added to the Sample Library");
                            router.refresh();
                          }}
                        >
                          Add to Sample Library
                        </button>
                      ) : null}
                      <ConfirmInline
                        label="Remove"
                        ariaLabel={`Remove ${title}`}
                        confirmLabel="Confirm Remove"
                        triggerClassName="text-muted-foreground"
                        onConfirm={async () => {
                          const result = await deleteSample(s.id).catch(() => null);
                          if (!result?.ok) return void toast.error("That did not remove. Try again.");
                          router.refresh();
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
              {column.length === 0 ? <p className="px-2 py-4 text-sm text-muted-foreground">{status === "requested" ? "Request a sample from a finish or a catalogue product." : "Nothing here."}</p> : null}
            </section>
          );
        })}
      </div>
    </>
  );
}
