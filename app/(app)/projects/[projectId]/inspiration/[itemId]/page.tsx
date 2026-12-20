import { and, eq } from "drizzle-orm";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ItemForm, PendingWatcher } from "@/components/inspiration/item-form";
import { ImageViewer, ItemActions } from "@/components/inspiration/item-view";
import { PaletteSwatches } from "@/components/inspiration/palette-swatches";
import { TagChips } from "@/components/inspiration/tag-chips";
import { ShopThisPhoto } from "@/components/pictures/shop-this-photo";
import { ClampedText } from "@/components/projects/workspace/clamped-text";
import { quietAction } from "@/components/projects/workspace/ui";
import { HelpIconLink } from "@/components/shell/page-header";
import { productsLikeInspiration } from "@/lib/catalogue/inspiration-products";
import { db } from "@/lib/db";
import { inspirationItems, users } from "@/lib/db/schema";
import { formatTimestamp } from "@/lib/format";
import { itemTitle, sentenceCase } from "@/lib/inspiration/display";
import { isKeyImage } from "@/lib/inspiration/key-images";
import { getInspirationItem, getStyleProfile, listInspiration } from "@/lib/inspiration/queries";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { sourceLabels } from "@/lib/validation/inspiration";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Inspiration Image" };

/** The small tag beside the date. A made picture is simply a Concept here. */
const sourceTags: Record<string, string> = { ...sourceLabels, generated: "Concept" };

/** The small label above each part of the side card. */
const label = "mb-2 text-[12px] font-medium text-muted-foreground";

function fileSize(bytes: number | null) {
  if (!bytes) return null;
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/** The six closest catalogue products to the picture, as small tiles. Streams in after the page. */
async function ProductsLikeThis({ studioId, itemId }: { studioId: string; itemId: string }) {
  const found = await productsLikeInspiration(studioId, itemId, 6);
  if (!found.length) return <p className="text-sm text-muted-foreground">Nothing in the catalogue looks like this picture yet.</p>;
  return (
    <ul className="grid grid-cols-3 gap-x-3 gap-y-4">
      {found.map((p) => (
        <li key={p.id} className="min-w-0">
          <Link href={`/catalogue/${p.id}`} className="group block">
            {p.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed catalogue thumbnails or supplier pictures of any size
              <img src={p.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-square w-full rounded-lg bg-white object-contain p-1.5 ring-1 ring-foreground/[0.08]" />
            ) : (
              <span className="flex aspect-square w-full items-center justify-center rounded-lg bg-muted text-[11.5px] text-muted-foreground">No Picture</span>
            )}
            <span className="mt-1.5 line-clamp-2 text-[12.5px] font-medium leading-snug group-hover:underline group-hover:underline-offset-4">{p.name}</span>
            <span className="block truncate text-[11.5px] text-muted-foreground">{p.supplierName}</span>
            <span className="block text-[12px] tabular-nums">{p.price}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ProductsLikeThisLoading() {
  return (
    <ul aria-hidden className="grid grid-cols-3 gap-x-3 gap-y-4">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i}>
          <span className="block aspect-square w-full animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
          <span className="mt-1.5 block h-3 w-4/5 rounded bg-muted" />
          <span className="mt-1 block h-3 w-1/2 rounded bg-muted" />
        </li>
      ))}
    </ul>
  );
}

export default async function InspirationItemPage({ params }: { params: Promise<{ projectId: string; itemId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { itemId } = await params;
  const item = z.uuid().safeParse(itemId).success ? await getInspirationItem(ctx.studio.id, itemId) : null;
  if (!item || item.projectId !== project.id) notFound();
  const [rooms, journeys, all, [extra], profile] = await Promise.all([
    listRooms(ctx.studio.id, project.id),
    loadRoomJourneys(ctx.studio.id, project.id),
    listInspiration(ctx.studio.id, project.id),
    db
      .select({ sizeBytes: inspirationItems.sizeBytes, addedBy: users.name })
      .from(inspirationItems)
      .leftJoin(users, eq(inspirationItems.createdBy, users.id))
      .where(and(eq(inspirationItems.studioId, ctx.studio.id), eq(inspirationItems.id, item.id)))
      .limit(1),
    getStyleProfile(ctx.studio.id, project.id, item.roomId ?? null),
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

  // The pictures before and after this one in the same room (or the whole project), newest first.
  const siblings = all.filter((i) => i.roomId === item.roomId);
  const at = siblings.findIndex((i) => i.id === item.id);
  const previous = at > 0 ? siblings[at - 1] : null;
  const next = at >= 0 && at < siblings.length - 1 ? siblings[at + 1] : null;
  const step = "inline-flex size-9 items-center justify-center rounded-md ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted pointer-coarse:size-11";

  const details = [
    { term: "Source", value: item.sourceUrl && host ? <a href={item.sourceUrl} target="_blank" rel="noreferrer noopener" className="underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">{host}</a> : sourceLabels[item.source] },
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
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <h1 className="min-w-0 text-[1.5rem] leading-tight break-words sm:text-[1.625rem]">{title}</h1>
            <ItemActions
              projectId={project.id}
              itemId={item.id}
              rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
              values={{ note: item.note ?? "", roomId: item.roomId ?? "", onMoodboard: item.onMoodboard }}
              prompt={item.source === "generated" ? item.prompt : null}
              backHref={back}
              profileHref={`${back}#style-profile`}
              inProfile={isKeyImage(profile?.content, item.id)}
            />
          </div>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
            <span className="inline-flex items-center rounded bg-muted px-1.5 py-px text-[11.5px] font-medium text-muted-foreground">{sourceTags[item.source] ?? "Picture"}</span>
            <span>Added {formatTimestamp(item.createdAt)}</span>
            <span>For: {room?.name ?? "Whole Project"}</span>
          </p>
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-8">
        <figure className="rise min-w-0">
          <ImageViewer src={`/api/inspiration/${item.id}/image`} alt={a?.description ?? title} />
          {item.prompt ? <figcaption className="mt-2.5 text-[13px] leading-relaxed break-words text-muted-foreground">Made From: {sentenceCase(item.prompt)}</figcaption> : null}
        </figure>

        <div className="rise grid min-w-0 content-start gap-5 rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          {item.status === "pending" ? (
            <p role="status" className="text-sm text-muted-foreground">
              This picture is being looked at. The page updates by itself.
            </p>
          ) : null}
          {item.status === "failed" ? <p className="text-sm text-muted-foreground">This picture could not be looked at. You can still use it on the moodboard.</p> : null}
          {a ? (
            <>
              {a.palette.length ? (
                <section aria-label="Colours">
                  <p className={label}>Palette</p>
                  <PaletteSwatches palette={a.palette} />
                </section>
              ) : null}
              <div className="grid gap-5 sm:grid-cols-2">
                <section aria-label="Style" className="min-w-0">
                  <p className={label}>Style</p>
                  <TagChips label="Style" tags={a.styleTags} />
                </section>
                <section aria-label="Mood" className="min-w-0">
                  <p className={label}>Mood</p>
                  <p className="text-sm leading-snug break-words">{a.mood ? sentenceCase(a.mood) : <span className="text-muted-foreground">Not identified</span>}</p>
                </section>
              </div>
              <section aria-label="Materials">
                <p className={label}>Materials</p>
                <TagChips label="Materials" tags={a.materials} max={6} />
              </section>
              <section aria-label="Description">
                <p className={label}>{item.source === "photo" ? "What Is There Now" : "What Is in the Picture"}</p>
                <ClampedText text={a.description} lines={5} className="text-[15px] text-foreground/90" />
              </section>
              <section aria-label="Products Like This">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-[12px] font-medium text-muted-foreground">Products Like This</p>
                  <ShopThisPhoto projectId={project.id} source="inspiration" id={item.id} look={quietAction} className="-my-1.5 -mr-2.5" guide={false}>
                    See All
                  </ShopThisPhoto>
                </div>
                <Suspense fallback={<ProductsLikeThisLoading />}>
                  <ProductsLikeThis studioId={ctx.studio.id} itemId={item.id} />
                </Suspense>
              </section>
            </>
          ) : null}
          <section aria-label="Details" className="border-t border-border/70 pt-5">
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
