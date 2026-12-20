"use client";

import { ImageDown, ImageUp, Puzzle, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { clipperImportStatus, findDomainListing, importDomainNow, startClipperImport } from "@/app/(app)/projects/listing-actions";
import { quiet, smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { CLIPPER_VERSION, configuredExtensionId } from "@/lib/clipper/connect";
import { handImportToExtension, pingExtension } from "@/lib/clipper/extension-client";
import { importedText, importRoute, type ClipperSeen, type ImportRoute } from "@/lib/listings/one-click";
import { cn } from "@/lib/utils";

/**
 * Import Photos and Floor Plan: the one main button on The Property. With the studio's Domain key and a full address
 * it imports the listing through Domain's official API. Otherwise the Web Clipper in the designer's own browser opens
 * the home's realestate.com.au page in a new tab, reads the photos and floor plan already on it, and sends them back
 * with a one time ticket. The card waits and shows what came in. Studio Anju never visits realestate.com.au itself.
 */

type Props = { projectId: string; domainSearch: boolean; clipperImport: boolean; propertyPage: string | null; compact?: boolean };

type Done = { photos: number; floorPlans: number; photoIds: string[]; at: number };
type Phase =
  | { kind: "idle" }
  | { kind: "searching" }
  | { kind: "importing" }
  | { kind: "opening" }
  | { kind: "waiting"; ticketId: string; files: number }
  | { kind: "done"; result: Done }
  | { kind: "error"; message: string }
  | { kind: "panel"; route: Exclude<ImportRoute, "domain" | "clipper" | "checking"> };

const failure = "That did not work. Check your connection and try again.";
const POLL_MS = 2500;
const WAIT_MS = 16 * 60_000;
const SHOW_DONE_MS = 10 * 60_000;
const doneKey = (projectId: string) => `sa-import:${projectId}`;

function savedResult(projectId: string): Done | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(doneKey(projectId)) ?? "null") as Done | null;
    return saved && Date.now() - saved.at < SHOW_DONE_MS ? saved : null;
  } catch {
    return null;
  }
}

export function OneClickImport({ projectId, domainSearch, clipperImport, propertyPage, compact = false }: Props) {
  const router = useRouter();
  const [clipper, setClipper] = useState<ClipperSeen>(undefined);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const stopped = useRef(false);

  // Whether the Web Clipper is in this browser, and connected, asked once when the card shows.
  useEffect(() => {
    stopped.current = false;
    const saved = savedResult(projectId);
    // Shown again after the card reloads with the new photos, so the designer sees what came in.
    if (saved) queueMicrotask(() => setPhase({ kind: "done", result: saved }));
    if (domainSearch && !clipperImport) return;
    pingExtension(configuredExtensionId()).then((reply) => setClipper(reply ? { connected: reply.connected, features: reply.features } : null));
    return () => {
      stopped.current = true;
    };
  }, [projectId, domainSearch, clipperImport]);

  const finish = useCallback(
    (result: Omit<Done, "at">) => {
      const done = { ...result, at: Date.now() };
      try {
        sessionStorage.setItem(doneKey(projectId), JSON.stringify(done));
      } catch {
        // Private browsing can refuse storage. The result still shows until the card reloads.
      }
      setPhase({ kind: "done", result: done });
      router.refresh();
    },
    [projectId, router],
  );

  async function wait(ticketId: string) {
    const until = Date.now() + WAIT_MS;
    while (!stopped.current && Date.now() < until) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const status = await clipperImportStatus(projectId, ticketId).catch(() => null);
      if (!status) continue;
      if (status.state === "done") return finish(status);
      if (status.state === "receiving") setPhase({ kind: "waiting", ticketId, files: status.files });
      if (status.state === "expired" || status.state === "missing") break;
    }
    if (!stopped.current) setPhase({ kind: "error", message: "Nothing arrived from the Web Clipper. Choose Import Photos and Floor Plan to try again, or upload the photos." });
  }

  async function viaClipper(route: ImportRoute) {
    if (route === "checking") return setPhase({ kind: "idle" });
    if (route !== "clipper" && route !== "domain") return setPhase({ kind: "panel", route });
    setPhase({ kind: "opening" });
    const started = await startClipperImport(projectId).catch(() => null);
    if (!started) return setPhase({ kind: "error", message: failure });
    if (!started.ok) return setPhase({ kind: "error", message: started.formError });
    const reply = await handImportToExtension(configuredExtensionId(), started.ticket, started.url);
    if (!reply.ok) return setPhase(reply.reason === "connect" ? { kind: "panel", route: "connect" } : { kind: "error", message: reply.error });
    setPhase({ kind: "waiting", ticketId: started.ticketId, files: 0 });
    void wait(started.ticketId);
  }

  // Asked again on each click, so a Web Clipper installed or connected since the card showed is found.
  async function clipperRouteNow(): Promise<ImportRoute> {
    let seen = clipper;
    if (clipperImport && propertyPage) {
      const reply = await pingExtension(configuredExtensionId());
      seen = reply ? { connected: reply.connected, features: reply.features } : null;
      setClipper(seen);
    }
    return importRoute({ domain: false, clipperReady: clipperImport, propertyPage, clipper: seen });
  }

  async function start() {
    if (!domainSearch) {
      setPhase({ kind: "opening" });
      return viaClipper(await clipperRouteNow());
    }
    setPhase({ kind: "searching" });
    const found = await findDomainListing(projectId).catch(() => null);
    if (!found) return setPhase({ kind: "error", message: failure });
    if (!found.ok) return setPhase({ kind: "error", message: found.formError });
    // No match on Domain: the Web Clipper is the next way in.
    if (!found.match) return viaClipper(await clipperRouteNow());
    setPhase({ kind: "importing" });
    const result = await importDomainNow(projectId, { id: found.match.id }).catch(() => null);
    if (!result) return setPhase({ kind: "error", message: failure });
    if (!result.ok) return setPhase({ kind: "error", message: result.formError });
    finish(result);
  }

  const busy = phase.kind === "searching" || phase.kind === "importing" || phase.kind === "opening" || phase.kind === "waiting";
  const label = phase.kind === "searching" ? "Searching Domain" : phase.kind === "importing" ? "Importing" : phase.kind === "opening" ? "Opening the Listing" : phase.kind === "waiting" ? "Waiting for the Listing" : "Import Photos and Floor Plan";
  const photos = `/projects/${projectId}/photos`;

  return (
    <div className={cn("grid gap-2", compact ? "w-full" : "contents")}>
      <button
        type="button"
        onClick={start}
        disabled={busy}
        data-guide="property.import"
        className={compact ? "inline-flex h-9 w-full items-center justify-center gap-2 whitespace-nowrap rounded-md bg-foreground px-3.5 text-[13px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-60 pointer-coarse:h-10" : smallPrimary}
      >
        <ImageDown aria-hidden className={compact ? "size-3.5" : undefined} strokeWidth={1.9} />
        {label}
      </button>
      {phase.kind === "idle" ? null : (
        <div role="status" aria-live="polite" className={cn("grid gap-2 rounded-xl bg-background/60 p-3 text-[13px] ring-1 ring-foreground/[0.08]", !compact && "basis-full")}>
          <Status phase={phase} photos={photos} onClose={() => setPhase({ kind: "idle" })} onDismiss={() => {
            try {
              sessionStorage.removeItem(doneKey(projectId));
            } catch {
              // Nothing kept.
            }
            setPhase({ kind: "idle" });
          }} />
        </div>
      )}
    </div>
  );
}

function Status({ phase, photos, onClose, onDismiss }: { phase: Phase; photos: string; onClose: () => void; onDismiss: () => void }) {
  const upload = (
    <Link href={photos} className={smallAction}>
      <ImageUp aria-hidden />
      Upload Photos and Plans
    </Link>
  );
  const close = (
    <button type="button" onClick={onClose} className="ml-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close">
      <X aria-hidden className="size-3.5" />
    </button>
  );

  switch (phase.kind) {
    case "searching":
      return <p className={quiet}>Looking for this home on Domain.</p>;
    case "importing":
      return <p className={quiet}>Bringing in the photos and floor plan from Domain, and sorting them by room.</p>;
    case "opening":
      return <p className={quiet}>Opening the home on realestate.com.au in a new tab.</p>;
    case "waiting":
      return (
        <p className={quiet}>
          {phase.files ? `${phase.files === 1 ? "1 file has" : `${phase.files} files have`} arrived. Sorting them by room.` : "The home is open in a new tab. The Web Clipper sends its photos and floor plan here once the page has loaded. If the page is not the listing, open the listing in that tab."}
        </p>
      );
    case "done":
      return (
        <>
          <div className="flex items-center gap-2">
            <p className="font-medium">{importedText(phase.result.photos, phase.result.floorPlans)}</p>
            <button type="button" onClick={onDismiss} className="ml-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close">
              <X aria-hidden className="size-3.5" />
            </button>
          </div>
          {phase.result.photoIds.length ? (
            <ul className="grid grid-cols-4 gap-1.5" aria-label="Imported photos">
              {phase.result.photoIds.slice(0, 8).map((id) => (
                <li key={id}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
                  <img src={`/api/site-photos/${id}/image`} alt="" loading="lazy" decoding="async" className="aspect-[4/3] w-full rounded-md bg-muted object-cover ring-1 ring-foreground/10" />
                </li>
              ))}
            </ul>
          ) : null}
          <p className={quiet}>Photos are in Site Photos, sorted by room. The floor plan is in Plans, being read for room sizes.</p>
        </>
      );
    case "error":
      return (
        <>
          <div className="flex items-start gap-2">
            <p role="alert" className="font-medium text-destructive">
              {phase.message}
            </p>
            {close}
          </div>
          <div className="flex flex-wrap gap-2">{upload}</div>
        </>
      );
    case "panel":
      return <Panel route={phase.route} upload={upload} close={close} />;
    default:
      return null;
  }
}

function Panel({ route, upload, close }: { route: Extract<Phase, { kind: "panel" }>["route"]; upload: React.ReactNode; close: React.ReactNode }) {
  const clipperLink = (text: string) => (
    <Link href="/catalogue/clipper" className={smallPrimary}>
      <Puzzle aria-hidden />
      {text}
    </Link>
  );
  const head = (title: string) => (
    <div className="flex items-center gap-2">
      <p className="font-medium">{title}</p>
      {close}
    </div>
  );

  if (route === "install")
    return (
      <>
        {head("Install the Web Clipper First")}
        <p className={quiet}>The Web Clipper brings in the photos and floor plan in one click, in Chrome or Edge. Set it up once:</p>
        <ol className="grid list-decimal gap-0.5 pl-5 text-muted-foreground">
          <li>Download it from the Web Clipper page.</li>
          <li>Load it on your browser&apos;s extensions page.</li>
          <li>Choose Connect, then click Import Photos and Floor Plan again.</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          {clipperLink("Install the Web Clipper")}
          {upload}
        </div>
      </>
    );
  if (route === "update")
    return (
      <>
        {head("Update the Web Clipper")}
        <p className={quiet}>Version {CLIPPER_VERSION} adds the one click import. Download it from the Web Clipper page, then choose Reload on your browser&apos;s extensions page.</p>
        <div className="flex flex-wrap gap-2">
          {clipperLink("Get the Update")}
          {upload}
        </div>
      </>
    );
  if (route === "connect")
    return (
      <>
        {head("Connect the Web Clipper")}
        <p className={quiet}>The Web Clipper is installed but not connected to your studio. Connect it once, then click Import Photos and Floor Plan again.</p>
        <div className="flex flex-wrap gap-2">
          {clipperLink("Connect the Web Clipper")}
          {upload}
        </div>
      </>
    );
  if (route === "address")
    return (
      <>
        {head("Add the Full Site Address")}
        <p className={quiet}>Add the street number, street, suburb, state and postcode in the project details, so the home&apos;s page can be found. Or upload the photos.</p>
        <div className="flex flex-wrap gap-2">{upload}</div>
      </>
    );
  return (
    <>
      {head("One Click Import Is Not Switched On Yet")}
      <p className={quiet}>Open the listing on realestate.com.au and use Clip This Listing in the Web Clipper, or upload the photos.</p>
      <div className="flex flex-wrap gap-2">{upload}</div>
    </>
  );
}
