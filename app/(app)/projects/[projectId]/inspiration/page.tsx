import type { Metadata } from "next";
import Link from "next/link";
import { AddInspiration } from "@/components/inspiration/add-inspiration";
import { BoardsList } from "@/components/inspiration/boards-list";
import { InspirationCardActions } from "@/components/inspiration/card-actions";
import { StoredImage } from "@/components/inspiration/image";
import { PendingWatcher, RetryAnalysisButton } from "@/components/inspiration/item-form";
import { StyleProfileForm } from "@/components/inspiration/style-profile-form";
import { SectionHeader } from "@/components/shell/page-header";
import { RoomJourneyStrip } from "@/components/projects/room-journey";
import { RoomFilter } from "@/components/projects/workspace/room-filter";
import { emptyLine, imageGrid, imageTile, secondAction } from "@/components/projects/workspace/ui";
import { imageCardHost } from "@/components/ui/image-card-actions";
import { Panel, Pill } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { itemTitle, titleCase } from "@/lib/inspiration/display";
import { getShownStyleProfile, listBoards, listInspiration } from "@/lib/inspiration/queries";
import { domainApiEnabled } from "@/lib/listings/domain-api";
import { importLeadFor } from "@/lib/listings/property";
import { listingsReady } from "@/lib/listings/ready";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { profileToForm, sourceLabels } from "@/lib/validation/inspiration";
import { cn } from "@/lib/utils";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Inspiration" };

type Item = Awaited<ReturnType<typeof listInspiration>>[number];

function ItemGrid({ list, base, projectId, rooms }: { list: Item[]; base: string; projectId: string; rooms: { id: string; name: string }[] }) {
  return (
    <ul className={cn(imageGrid, "gap-y-5 xl:grid-cols-5")}>
      {list.map((item) => {
        const room = rooms.find((r) => r.id === item.roomId)?.name ?? null;
        const name = itemTitle(item, room, sourceLabels[item.source]);
        const tags = item.analysis?.styleTags.slice(0, 3) ?? [];
        return (
          <li key={item.id} className={imageCardHost}>
            <Link href={`${base}/${item.id}`} className="group block">
              <span className={cn(imageTile, "block transition-shadow duration-300 group-hover:shadow-[var(--shadow-lift)]")}>
                <StoredImage itemId={item.id} alt={item.analysis?.description ?? name} className="aspect-[4/5] w-full transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100" />
              </span>
              <span className="mt-2 block truncate text-sm font-medium group-hover:underline group-hover:underline-offset-4">{name}</span>
              <span className="mt-1 flex flex-wrap gap-1">
                <span className="inline-flex h-5 items-center rounded bg-muted px-1.5 text-[11.5px] font-medium text-foreground">{titleCase(sourceLabels[item.source])}</span>
                {item.status === "pending" ? (
                  <Pill>Being looked at</Pill>
                ) : item.status === "failed" ? (
                  <Pill tone="warn">Could not be analysed</Pill>
                ) : (
                  tags.map((t) => (
                    <span key={t} className="inline-flex h-5 max-w-full items-center truncate rounded px-1.5 text-[11.5px] text-muted-foreground ring-1 ring-inset ring-foreground/12">
                      {titleCase(t)}
                    </span>
                  ))
                )}
              </span>
            </Link>
            <InspirationCardActions projectId={projectId} item={{ id: item.id, roomId: item.roomId, note: item.note, onMoodboard: item.onMoodboard, source: item.source, contentType: item.contentType }} name={name} rooms={rooms} />
          </li>
        );
      })}
    </ul>
  );
}

export default async function InspirationPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ room?: string }> }) {
  const { ctx, project } = await loadProject(params);
  const rooms = await listRooms(ctx.studio.id, project.id);
  const requested = (await searchParams).room;
  const room = rooms.find((r) => r.id === requested) ?? null;
  const [items, boards, profile, journeys] = await Promise.all([listInspiration(ctx.studio.id, project.id), listBoards(ctx.studio.id, project.id), getShownStyleProfile(ctx.studio.id, project.id, room?.id ?? null), loadRoomJourneys(ctx.studio.id, project.id)]);
  const journey = room ? journeys.get(room.id) : undefined;

  const visible = room ? items.filter((i) => i.roomId === room.id) : items;
  const inspiration = visible.filter((i) => i.source !== "photo");
  const photos = visible.filter((i) => i.source === "photo");
  const pending = items.filter((i) => i.status === "pending").length;
  const failed = items.filter((i) => i.status === "failed").length;
  const roomName = (id: string | null) => rooms.find((r) => r.id === id)?.name ?? "Whole Project";
  const base = `/projects/${project.id}/inspiration`;
  const roomList = rooms.map((r) => ({ id: r.id, name: r.name }));

  return (
    <>
      {pending ? <PendingWatcher /> : null}
      <SectionHeader title="Inspiration" intro="Collect what the client loves, then turn it into a style profile that guides every selection." route="/projects/[projectId]/inspiration">
        <Link href={`/projects/${project.id}/moodboard${room ? `?room=${room.id}` : ""}`} className={secondAction}>
          View Moodboard
        </Link>
      </SectionHeader>

      {rooms.length ? (
        <RoomFilter
          className="rise -mt-1 mb-5"
          value={room?.id ?? ""}
          rooms={rooms.map((r) => ({ id: r.id, name: r.name, count: items.filter((i) => i.roomId === r.id).length }))}
          total={items.length}
          noun={["picture", "pictures"]}
        />
      ) : null}
      {journey ? <RoomJourneyStrip journey={journey} className="rise mb-5" /> : null}

      {pending || failed ? (
        <p role="status" className="mb-5 rounded-xl bg-brand/10 px-4 py-2.5 text-sm leading-relaxed text-foreground">
          {pending ? `${pending === 1 ? "1 image is" : `${pending} images are`} being looked at. This page updates by itself. ` : ""}
          {failed ? (
            <>
              {failed === 1 ? "1 image" : `${failed} images`} could not be analysed. <RetryAnalysisButton projectId={project.id} />
            </>
          ) : null}
        </p>
      ) : null}

      <Panel className="rise" title="Add Inspiration" data-guide="inspiration.add">
        <AddInspiration key={room?.id ?? "project"} projectId={project.id} rooms={rooms.map((r) => ({ id: r.id, name: r.name }))} roomId={room?.id ?? ""} listings={await listingsReady()} domain={domainApiEnabled()} lead={(await listingsReady()) ? await importLeadFor(project.siteAddress) : undefined} />
      </Panel>

      <section className="mt-8" data-guide="inspiration.grid">
        <h2 className="mb-3 text-xl leading-tight">
          {room ? `${room.name} Inspiration` : "All Inspiration"} <span className="font-sans text-sm text-muted-foreground">({inspiration.length})</span>
        </h2>
        {inspiration.length ? <ItemGrid list={inspiration} base={base} projectId={project.id} rooms={roomList} /> : <p className={emptyLine}>Nothing here yet. Add a link, upload images, link a Pinterest board or describe a look above.</p>}
      </section>

      {photos.length ? (
        <section className="mt-8">
          <h2 className="mb-3 text-xl leading-tight">
            Room Photos <span className="font-sans text-sm text-muted-foreground">({photos.length})</span>
          </h2>
          <ItemGrid list={photos} base={base} projectId={project.id} rooms={roomList} />
        </section>
      ) : null}

      {boards.length ? (
        <Panel className="mt-8" title="Linked Pinterest Boards" flush>
          <BoardsList
            projectId={project.id}
            boards={boards.map((b) => ({
              id: b.id,
              title: b.title ?? `${b.username} / ${b.boardSlug}`,
              url: b.url,
              scope: roomName(b.roomId),
              status: b.lastSyncedAt ? `Last checked ${formatTimestamp(b.lastSyncedAt)}` : "Not checked yet",
              error: b.lastSyncError,
            }))}
          />
        </Panel>
      ) : null}

      <section id="style-profile" aria-label="Style profile" data-guide="inspiration.profile" className="rise mt-8 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
        {profile.fromProject ? <p className="mb-3 text-[13px] text-muted-foreground">This room has no profile of its own yet, so it starts from the whole project&apos;s. Saving here keeps a copy for this room.</p> : null}
        {/* The key resets the form when switching between rooms. */}
        <StyleProfileForm
          key={room?.id ?? "project"}
          projectId={project.id}
          roomId={room?.id ?? ""}
          initial={profileToForm(profile.content)}
          hasSaved={Boolean(profile.own)}
          scopeName={room ? room.name : "Whole Project"}
          lastSaved={profile.own ? formatTimestamp(profile.own.updatedAt) : null}
          sources={inspiration.filter((i) => i.status === "analysed").slice(0, 5).map((i) => ({ id: i.id, alt: i.analysis?.description ?? i.title ?? "Inspiration image" }))}
        />
      </section>
    </>
  );
}
