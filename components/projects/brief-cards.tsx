import { CircleAlert, DoorOpen, Palette, Pencil } from "lucide-react";
import Link from "next/link";
import { CardHeader, cardSurface, countOf } from "@/components/projects/workspace/card-header";
import { emptyLine, smallAction } from "@/components/projects/workspace/ui";
import type { StyleProfileContent } from "@/lib/db/schema/inspiration";
import { formatDimensions } from "@/lib/format";
import { titleCase } from "@/lib/inspiration/display";
import { cn } from "@/lib/utils";

// The two cards under the design brief that are read here but changed on their own pages: the project's style
// profile (changed on Inspiration) and its rooms (changed on Rooms).

const isHex = (value: string) => /^#[0-9a-fA-F]{6}$/.test(value);
const chip = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] leading-none ring-1";
const subhead = "mb-2 text-[13px] font-medium text-muted-foreground";

function EditLink({ href, title }: { href: string; title: string }) {
  return (
    <Link href={href} className={smallAction}>
      <Pencil aria-hidden />
      Edit<span className="sr-only"> {title}</span>
    </Link>
  );
}

/** Whether a style profile has anything for Style and Colours to show. The card is left out until it does. */
export const styleHasContent = (content: StyleProfileContent) => content.palette.some((c) => isHex(c.hex)) || content.keywords.length > 0 || content.materials.length > 0 || content.avoid.length > 0;

/** Style and Colours: the palette as chips, then the looks the client likes and what to avoid. */
export function BriefStyleCard({ projectId, content }: { projectId: string; content: StyleProfileContent }) {
  const palette = content.palette.filter((c) => isHex(c.hex));
  const likes = [...content.keywords, ...content.materials];
  return (
    <section aria-labelledby="brief-style-title" data-guide="brief.style" className={cn(cardSurface, "rise p-5")}>
      <CardHeader id="brief-style-title" icon={Palette} title="Style and Colours" count={palette.length ? countOf(palette.length, "colour") : null} action={<EditLink href={`/projects/${projectId}/inspiration`} title="Style and Colours" />} />
      <div className="grid gap-4">
        {palette.length ? (
          <ul aria-label="Colour palette" className="flex flex-wrap gap-1.5">
            {palette.map((c, i) => (
              <li key={`${c.hex}-${i}`} title={c.hex} className={cn(chip, "bg-background/60 py-1 pl-1 ring-foreground/10")}>
                <span aria-hidden className="size-5 shrink-0 rounded-[5px] ring-1 ring-inset ring-foreground/15" style={{ backgroundColor: c.hex }} />
                {c.name ? titleCase(c.name) : c.hex}
              </li>
            ))}
          </ul>
        ) : null}
        {likes.length ? (
          <div>
            <p className={subhead}>Likes</p>
            <ul className="flex flex-wrap gap-1.5">
              {likes.map((item, i) => (
                <li key={`${item}-${i}`} className={cn(chip, "bg-muted ring-foreground/10")}>
                  {titleCase(item)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {content.avoid.length ? (
          <div>
            <p className={subhead}>Avoid</p>
            <ul className="flex flex-wrap gap-1.5">
              {content.avoid.map((item, i) => (
                <li key={`${item}-${i}`} className={cn(chip, "bg-clay/10 ring-clay/25")}>
                  <CircleAlert aria-hidden className="size-3.5" strokeWidth={1.8} />
                  {titleCase(item)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}

type Room = { id: string; name: string; lengthMm: number | null; widthMm: number | null };

/** Rooms in Scope: each room with its size, two across. Each opens its room page. */
export function BriefRoomsCard({ projectId, rooms }: { projectId: string; rooms: Room[] }) {
  return (
    <section aria-labelledby="brief-rooms-title" data-guide="brief.rooms" className={cn(cardSurface, "rise p-5")}>
      <CardHeader id="brief-rooms-title" icon={DoorOpen} title="Rooms in Scope" count={rooms.length ? countOf(rooms.length, "room") : null} action={<EditLink href={`/projects/${projectId}/rooms`} title="Rooms in Scope" />} />
      {rooms.length ? (
        <ul className="grid gap-1 sm:grid-cols-2">
          {rooms.map((r) => {
            const size = formatDimensions(r.lengthMm, r.widthMm, null);
            return (
              <li key={r.id} className="min-w-0">
                <Link href={`/projects/${projectId}/rooms/${r.id}`} className="-mx-2 flex min-w-0 items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted/60">
                  <span className="truncate font-medium">{r.name}</span>
                  <span className="shrink-0 text-[13px] text-muted-foreground">{size ?? "No size yet"}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={emptyLine}>No rooms yet. Add them on Rooms.</p>
      )}
    </section>
  );
}
