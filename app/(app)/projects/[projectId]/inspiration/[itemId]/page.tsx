import { and, eq } from "drizzle-orm";
import { ChevronLeft, ChevronRight, Image as ImageIcon, Link2, Pin, Sparkles, Upload, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ItemForm, PendingWatcher } from "@/components/inspiration/item-form";
import { ImageViewer, ItemActions } from "@/components/inspiration/item-view";
import { PaletteStrip } from "@/components/inspiration/palette-strip";
import { TagChips } from "@/components/inspiration/tag-chips";
import { ClampedText } from "@/components/projects/workspace/clamped-text";
import { HelpIconLink } from "@/components/shell/page-header";
import { db } from "@/lib/db";
import { inspirationItems, users } from "@/lib/db/schema";
import { formatTimestamp } from "@/lib/format";
import { itemTitle, sentenceCase } from "@/lib/inspiration/display";
import { getInspirationItem, listInspiration } from "@/lib/inspiration/queries";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { sourceLabels } from "@/lib/validation/inspiration";
import { ShopThisPhoto } from "@/components/pictures/shop-this-photo";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Inspiration Image" };

const sourceIcons: Record<string, LucideIcon> = { link: Link2, upload: Upload, pinterest: Pin, generated: Sparkles, photo: ImageIcon };

const label = "mb-1.5 text-[12.5px] font-medium text-muted-foreground";

function fileSize(bytes: number | null) {
  if (!bytes) return null;
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/** The lead sentence of a description in the heading face, and the rest under it. */
function Description({ text }: { text: string }) {
  const end = text.search(/[.!?](\s|$)/);
  const lead = end < 0 ? text : text.slice(0, end + 1);
  const rest = end < 0 ? "" : text.slice(end + 1).trim();
  return (
    <div>
      <p className="font-heading text-[1.15rem] leading-snug">{lead}</p>
      {rest ? <ClampedText text={rest} lines={4} className="mt-1.5 text-[15px] leading-relaxed text-foreground/85" /> : null}
    </div>
  );
}

export default async function InspirationItemPage({ params }: { params: Promise<{ projectId: string; itemId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { itemId } = await params;
  const item = z.uuid().safeParse(itemId).success ? await getInspirationItem(ctx.studio.id, itemId) : null;
  if (!item || item.projectId !== project.id) notFound();
  const [rooms, journeys, all, [extra]] = await Promise.all([
    listRooms(ctx.studio.id, project.id),
    loadRoomJourneys(ctx.studio.id, project.id),
    listInspiration(ctx.studio.id, project.id),
    db
      .select({ sizeBytes: inspirationItems.sizeBytes, addedBy: users.name })
      .from(inspirationItems)
      .leftJoin(users, eq(inspirationItems.createdBy, users.id))
      .where(and(eq(inspirationItems.studioId, ctx.studio.id), eq(inspirationItems.id, item.id)))
      .limit(1),
  ]);
  // Each room's next step once this image is filed under it. The image itself counts as the room's inspiration.
  const nextByRoom = Object.fromEntries(
    [...journeys].flatMap(([roomId, j]) => {
      const step = j.steps.find((s) => !s.done && s.key !== "inspiration");
      return step ? [[roomId, { action: step.action, href: step.href }]] : [];
    }),
  );
  const base = `/projects/${project.id}/inspiration`;
  const room = rooms.find((r) => r.id === item.roomId) ?? null;
  const roomQuery = room ? `?room=${room.id}` : "";
  const back = `${base}${roomQuery}`;
  const a = item.analysis;
  const host = item.sourceUrl ? new URL(item.sourceUrl).hostname.replace(/^www\./, "") : null;
  const title = itemTitle(item, room?.name ?? null, sourceLabels[item.source]);
  const SourceIcon = sourceIcons[item.source] ?? ImageIcon;

  // The pictures before and after this one in the same room (or the whole project), newest first.
  const siblings = all.filter((i) => i.roomId === item.roomId);
  const at = siblings.findIndex((i) => i.id === item.id);
  const previous = at > 0 ? siblings[at - 1] : null;
  const next = at >= 0 && at < siblings.length - 1 ? siblings[at + 1] : null;
  const step = "inline-flex size-9 items-center justify-center rounded-md ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted pointer-coarse:size-11";

  const details = [
    { term: "Source", value: item.sourceUrl && host ? <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">{host}</a> : sourceLabels[item.source] },
    { term: "Added", value: `${formatTimestamp(item.createdAt)}${extra?.addedBy ? ` by ${extra.addedBy}` : ""}` },
    { term: "File", value: [item.contentType.replace("image/", "").toUpperCase(), fileSize(extra?.sizeBytes ?? null)].filter(Boolean).join(", ") },
  ];

  return (
    <>
      {item.status === "pending" ? <PendingWatcher /> : null}
      <header className="rise mb-5 grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={back} className="inline-flex min-h-11 items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground pointer-fine:min-h-0">
            <ChevronLeft aria-hidden className="size-3.5" strokeWidth={1.8} />
            Back to {room ? `${room.name} Inspiration` : "Inspiration"}
          </Link>
          <nav aria-label="Step through pictures" className="flex items-center gap-1.5">
            {previous ? (
              <Link href={`${base}/${previous.id}`} aria-label="Previous Picture" className={step}>
                <ChevronLeft aria-hidden className="size-4" strokeWidth={1.8} />
              </Link>
            ) : null}
            {siblings.length > 1 ? (
              <span className="px-1 text-[13px] text-muted-foreground">
                {at + 1} of {siblings.length}
              </span>
            ) : null}
            {next ? (
              <Link href={`${base}/${next.id}`} aria-label="Next Picture" className={step}>
                <ChevronRight aria-hidden className="size-4" strokeWidth={1.8} />
              </Link>
            ) : null}
            <HelpIconLink route="/projects/[projectId]/inspiration/[itemId]" />
          </nav>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-[1.5rem] leading-tight break-words sm:text-[1.625rem]">{title}</h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 font-medium text-foreground">
                <SourceIcon aria-hidden className="size-3.5" strokeWidth={1.8} />
                {sourceLabels[item.source]}
              </span>
              <span>Added {formatTimestamp(item.createdAt)}</span>
              <span>For: {room?.name ?? "Whole Project"}</span>
            </p>
          </div>
          <ItemActions
            projectId={project.id}
            itemId={item.id}
            rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
            values={{ note: item.note ?? "", roomId: item.roomId ?? "", onMoodboard: item.onMoodboard }}
            prompt={item.source === "generated" ? item.prompt : null}
            backHref={back}
            profileHref={`${back}#style-profile`}
          />
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <figure className="rise min-w-0">
          <ImageViewer src={`/api/inspiration/${item.id}/image`} alt={a?.description ?? title} />
          {item.prompt ? <figcaption className="mt-2.5 text-sm leading-relaxed text-muted-foreground">Made from: {sentenceCase(item.prompt)}</figcaption> : null}
          <div className="mt-2.5">
            <ShopThisPhoto projectId={project.id} source="inspiration" id={item.id} className="text-sm" />
          </div>
        </figure>

        <div className="rise grid content-start gap-5 rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          {item.status === "pending" ? (
            <p role="status" className="text-muted-foreground">
              This picture is being looked at. The page updates by itself.
            </p>
          ) : null}
          {item.status === "failed" ? <p className="text-muted-foreground">This picture could not be looked at. You can still use it on the moodboard.</p> : null}
          {a ? (
            <>
              {a.palette.length ? (
                <section aria-label="Colours">
                  <p className={label}>Palette</p>
                  <PaletteStrip palette={a.palette} height="h-14" />
                </section>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <section aria-label="Style">
                  <p className={label}>Style</p>
                  <TagChips label="Style" tags={a.styleTags} />
                </section>
                <section aria-label="Mood">
                  <p className={label}>Mood</p>
                  <TagChips label="Mood" tags={a.mood ? [a.mood] : []} />
                </section>
              </div>
              <section aria-label="Materials">
                <p className={label}>Materials</p>
                <TagChips label="Materials" tags={a.materials} />
              </section>
              <section aria-label="Description">
                <p className={label}>{item.source === "photo" ? "What Is There Now" : "What Is in the Picture"}</p>
                <Description text={a.description} />
              </section>
            </>
          ) : null}
          <section aria-label="Details" className="border-t border-border/70 pt-4">
            <dl className="mb-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-sm">
              {details.map((d) => (
                <div key={d.term} className="contents">
                  <dt className="text-muted-foreground">{d.term}</dt>
                  <dd className="min-w-0 break-words">{d.value}</dd>
                </div>
              ))}
            </dl>
            <ItemForm projectId={project.id} itemId={item.id} rooms={rooms.map((r) => ({ id: r.id, name: r.name }))} initial={{ note: item.note ?? "", roomId: item.roomId ?? "", onMoodboard: item.onMoodboard }} backHref={back} nextByRoom={nextByRoom} />
          </section>
        </div>
      </div>
    </>
  );
}
