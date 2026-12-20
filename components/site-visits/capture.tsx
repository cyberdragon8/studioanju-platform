"use client";

import { upload } from "@vercel/blob/client";
import { Camera, Mic, NotebookPen, Ruler, Square } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { addVisitMeasurement, addVisitNote, deleteVisitItem, finishVisit, registerVisitFile, retagVisitItem } from "@/app/(app)/projects/visit-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Pill } from "@/components/ui/panel";
import { Textarea } from "@/components/ui/textarea";
import { imageUploadTypes } from "@/lib/inspiration/image-type";
import { cn } from "@/lib/utils";
import { baseMediaType, visitMeasurementSchema, visitNoteSchema, type RoomTag } from "@/lib/validation/site-visits";
import { PhotoToInspiration, VisitItemBody, type TimelineItem } from "./timeline";

type Room = { id: string; name: string };
type Props = { projectId: string; visitId: string; uploadPrefix: string; rooms: Room[]; items: TimelineItem[] };

// ----- Upload queue -----
// Everything captured goes through one in-memory queue, in order. A job that fails because the connection
// dropped waits and tries again, sooner if the browser says it is back online. A job the server refuses is dropped
// with a message. The queue lives only while this page is open, so leaving with jobs waiting is warned about.

class Refused extends Error {}
type Job = { id: string; kind: TimelineItem["kind"]; summary: string; roomLabel: string | null; preview?: string; state: "waiting" | "sending" | "retrying"; tries?: number; serverId?: string; run: () => Promise<string> };

const backoff = [2000, 5000, 10000, 30000];
function waitForRetry(ms: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener("online", done);
  });
}
const resultId = (r: { ok: true; id: string } | { ok: false; formError?: string; fieldErrors?: Record<string, string[] | undefined> }) => {
  if (r.ok) return r.id;
  throw new Refused(("formError" in r && r.formError) || Object.values(r.fieldErrors ?? {}).flat()[0] || "That could not be saved.");
};

// Resizes a photo to about 2000 pixels on its long side as a JPEG, so it uploads quickly on a phone connection.
async function compressPhoto(file: File): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) return imageUploadTypes.includes(file.type) ? file : null;
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.85));
}

const recorderTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
const MAX_RECORDING_SECONDS = 10 * 60;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const bigButton =
  "flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl bg-card px-3 py-4 text-base font-medium shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.08] transition-colors hover:ring-foreground/30 aria-pressed:bg-foreground aria-pressed:text-background disabled:opacity-50";
const chip =
  "inline-flex min-h-11 shrink-0 items-center rounded-md border border-input bg-background px-4 text-sm font-medium transition-colors aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background";

export function VisitCapture({ projectId, visitId, uploadPrefix, rooms, items }: Props) {
  const router = useRouter();
  const ids = useId();
  const [tag, setTag] = useState<RoomTag>({ roomId: "", roomName: "" });
  const [newRooms, setNewRooms] = useState<string[]>([]);
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState("");
  const [panel, setPanel] = useState<"note" | "measurement" | "voice" | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [online, setOnline] = useState(true);
  const [finishing, setFinishing] = useState(false);
  const queue = useRef<Job[]>([]);
  const running = useRef(false);
  const photoInput = useRef<HTMLInputElement>(null);

  // Room names typed on site that are not rooms in the project yet.
  const extraNames = [...new Set([...items.filter((i) => !i.roomId && i.roomName).map((i) => i.roomName!), ...newRooms])].filter(
    (n) => !rooms.some((r) => r.name.toLowerCase() === n.toLowerCase()),
  );
  const roomLabel = (t: RoomTag) => (t.roomId ? rooms.find((r) => r.id === t.roomId)?.name ?? null : t.roomName || null);

  const sync = () => setJobs([...queue.current]);
  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (;;) {
        const job = queue.current.find((j) => !j.serverId);
        if (!job) break;
        if (!navigator.onLine) {
          job.state = "retrying";
          sync();
          await waitForRetry(30000);
          continue;
        }
        job.state = "sending";
        sync();
        try {
          job.serverId = await job.run();
          sync();
          router.refresh();
        } catch (error) {
          if (error instanceof Refused) {
            queue.current = queue.current.filter((j) => j !== job);
            sync();
            toast.error(error.message);
            continue;
          }
          job.tries = (job.tries ?? 0) + 1;
          job.state = "retrying";
          sync();
          await waitForRetry(backoff[Math.min(job.tries - 1, backoff.length - 1)]);
        }
      }
    } finally {
      running.current = false;
    }
  }, [router]);

  const enqueue = (job: Omit<Job, "id" | "state">) => {
    queue.current.push({ ...job, id: crypto.randomUUID(), state: "waiting" });
    sync();
    void pump();
  };

  // Once the saved item shows in the timeline from the server, the queued copy is no longer needed.
  useEffect(() => {
    const have = new Set(items.map((i) => i.id));
    const before = queue.current.length;
    queue.current = queue.current.filter((j) => {
      const done = j.serverId && have.has(j.serverId);
      if (done && j.preview) URL.revokeObjectURL(j.preview);
      return !done;
    });
    if (queue.current.length !== before) setJobs([...queue.current]);
  }, [items]);

  const waiting = jobs.filter((j) => !j.serverId).length;
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const warn = (e: BeforeUnloadEvent) => {
      if (queue.current.some((j) => !j.serverId)) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("beforeunload", warn);
    };
  }, []);

  // ----- Capturing -----

  const uploadAndRegister = (kind: "photo" | "voice", file: Blob, contentType: string, extension: string, t: RoomTag) => {
    let pathname: string | null = null;
    return async () => {
      // Kept between tries, so a file that reached the store is not sent twice when only the save step failed.
      pathname ??= (await upload(`${uploadPrefix}visits/${visitId}/${kind}.${extension}`, file, { access: "private", handleUploadUrl: "/api/uploads", clientPayload: `${projectId}|${kind === "photo" ? "image" : "audio"}`, contentType })).pathname;
      return resultId(await registerVisitFile({ visitId, kind, pathname, ...t }));
    };
  };

  const onPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const t = { ...tag };
    for (const file of Array.from(files)) {
      const blob = await compressPhoto(file);
      if (!blob) {
        toast.error("That photo could not be read. Try taking it again.");
        continue;
      }
      const type = blob.type || "image/jpeg";
      const extension = type === "image/png" ? "png" : type === "image/webp" ? "webp" : type === "image/gif" ? "gif" : "jpg";
      enqueue({ kind: "photo", summary: "Photo", roomLabel: roomLabel(t), preview: URL.createObjectURL(blob), run: uploadAndRegister("photo", blob, type, extension, t) });
    }
    if (photoInput.current) photoInput.current.value = "";
  };

  const onRecording = (blob: Blob, seconds: number) => {
    const type = baseMediaType(blob.type || "audio/webm");
    enqueue({ kind: "voice", summary: `Voice note, ${clock(seconds)}`, roomLabel: roomLabel(tag), run: uploadAndRegister("voice", blob, type, type === "audio/mp4" ? "m4a" : "webm", { ...tag }) });
  };

  const chooseNewRoom = () => {
    const name = newName.trim().replace(/\s+/g, " ");
    if (name.length < 2) return toast.error("Enter a room name, like Sunroom");
    const existing = rooms.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (existing) setTag({ roomId: existing.id, roomName: "" });
    else {
      setNewRooms((n) => [...n, name]);
      setTag({ roomId: "", roomName: name });
    }
    setNewName("");
    setNaming(false);
  };

  const toggle = (p: typeof panel) => setPanel((current) => (current === p ? null : p));

  return (
    <div className="grid gap-6">
      <section aria-label="Room" className="rise grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <p className="eyebrow">Tag to a Room</p>
          <UploadStatus waiting={waiting} online={online} />
        </div>
        <div role="group" aria-label="Choose a room" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <button type="button" className={chip} aria-pressed={!tag.roomId && !tag.roomName} onClick={() => setTag({ roomId: "", roomName: "" })}>
            No Room
          </button>
          {rooms.map((r) => (
            <button key={r.id} type="button" className={chip} aria-pressed={tag.roomId === r.id} onClick={() => setTag({ roomId: r.id, roomName: "" })}>
              {r.name}
            </button>
          ))}
          {extraNames.map((n) => (
            <button key={n} type="button" className={chip} aria-pressed={!tag.roomId && tag.roomName === n} onClick={() => setTag({ roomId: "", roomName: n })}>
              {n}
            </button>
          ))}
          <button type="button" className={cn(chip, "border-dashed")} aria-expanded={naming} onClick={() => setNaming((v) => !v)}>
            New Room
          </button>
        </div>
        {naming ? (
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid min-w-0 flex-1 gap-1.5">
              <Label htmlFor={`${ids}-room`}>Room Name</Label>
              <Input
                id={`${ids}-room`}
                value={newName}
                maxLength={80}
                autoComplete="off"
                autoFocus
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    chooseNewRoom();
                  }
                }}
              />
            </div>
            <Button type="button" size="lg" onClick={chooseNewRoom}>
              Use Room
            </Button>
          </div>
        ) : null}
      </section>

      <section aria-label="Capture" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button type="button" className={bigButton} onClick={() => photoInput.current?.click()}>
          <Camera aria-hidden className="size-7" strokeWidth={1.6} />
          Photo
        </button>
        <input ref={photoInput} type="file" accept="image/*" capture="environment" multiple className="sr-only" tabIndex={-1} aria-label="Take a photo" onChange={(e) => onPhotos(e.target.files)} />
        <button type="button" className={bigButton} aria-pressed={panel === "voice"} onClick={() => toggle("voice")}>
          <Mic aria-hidden className="size-7" strokeWidth={1.6} />
          Voice Note
        </button>
        <button type="button" className={bigButton} aria-pressed={panel === "note"} onClick={() => toggle("note")}>
          <NotebookPen aria-hidden className="size-7" strokeWidth={1.6} />
          Note
        </button>
        <button type="button" className={bigButton} aria-pressed={panel === "measurement"} onClick={() => toggle("measurement")}>
          <Ruler aria-hidden className="size-7" strokeWidth={1.6} />
          Measurement
        </button>
      </section>

      {panel ? (
        <section aria-label={panel === "voice" ? "Record a voice note" : panel === "note" ? "Add a note" : "Add a measurement"} className="rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
          <p className="mb-4 text-sm text-muted-foreground">For {roomLabel(tag) ?? "no particular room"}</p>
          {panel === "voice" ? <VoiceRecorder onDone={onRecording} /> : null}
          {panel === "note" ? (
            <NoteForm
              onSave={(text) => {
                const t = { ...tag };
                enqueue({ kind: "note", summary: text, roomLabel: roomLabel(t), run: async () => resultId(await addVisitNote(visitId, { text, ...t })) });
              }}
            />
          ) : null}
          {panel === "measurement" ? (
            <MeasurementForm
              onSave={(label, metres) => {
                const t = { ...tag };
                enqueue({ kind: "measurement", summary: `${label}: ${metres} m`, roomLabel: roomLabel(t), run: async () => resultId(await addVisitMeasurement(visitId, { label, metres, ...t })) });
              }}
            />
          ) : null}
        </section>
      ) : null}

      <section aria-label="Captured so far" className="grid gap-3">
        <h2 className="text-base leading-tight">Captured So Far</h2>
        {items.length === 0 && jobs.length === 0 ? <p className="text-muted-foreground">Nothing yet. Take a photo, record a voice note, or add a note or measurement.</p> : null}
        <ol className="grid gap-3">
          {[...jobs.filter((j) => !j.serverId)].reverse().map((j) => (
            <li key={j.id} className="flex items-start gap-4 rounded-2xl bg-card p-4 ring-1 ring-foreground/[0.06]">
              {j.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={j.preview} alt="" className="size-16 shrink-0 rounded-xl object-cover" />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 break-words">{j.summary}</p>
                <p className="mt-1 text-sm text-muted-foreground">{j.roomLabel ?? "No room"}</p>
              </div>
              <Pill tone={j.state === "retrying" ? "warn" : "neutral"}>{j.state === "sending" ? "Uploading" : j.state === "retrying" ? "Will Retry" : "Waiting"}</Pill>
            </li>
          ))}
          {[...items].reverse().map((item) => (
            <li key={item.id} className="grid gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/[0.06]">
              <VisitItemBody item={item} canDelete />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <RetagSelect item={item} rooms={rooms} extraNames={extraNames} />
                {item.kind === "photo" ? <PhotoToInspiration itemId={item.id} done={item.inInspiration} /> : null}
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center text-sm underline underline-offset-4"
                  onClick={async () => {
                    const r = await deleteVisitItem(item.id).catch(() => null);
                    if (!r?.ok) toast.error(r && "formError" in r ? r.formError : "That did not work. Check your connection and try again.");
                    router.refresh();
                  }}
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <div className="sticky bottom-3 z-10 grid gap-2 rounded-2xl bg-background/90 p-3 ring-1 ring-foreground/[0.06] backdrop-blur sm:flex sm:items-center sm:justify-between">
        <p className="px-1 text-sm text-muted-foreground">{waiting ? "Uploads must finish before you finish the visit." : "When you have everything, finish the visit and the brief and rooms are drafted for you to check."}</p>
        <Button
          type="button"
          size="lg"
          disabled={finishing || waiting > 0 || items.length === 0}
          onClick={async () => {
            setFinishing(true);
            const r = await finishVisit(visitId).catch(() => null);
            if (!r?.ok) toast.error(r && "formError" in r ? r.formError : "That did not work. Check your connection and try again.");
            router.refresh();
            setFinishing(false);
          }}
        >
          {finishing ? "Finishing" : "Finish Visit"}
        </Button>
      </div>
    </div>
  );
}

function UploadStatus({ waiting, online }: { waiting: number; online: boolean }) {
  if (!waiting && online) return null;
  return (
    <p role="status" className="text-sm">
      <Pill tone={online ? "brand" : "warn"}>{waiting ? `${waiting} waiting to upload${online ? "" : ", offline"}` : "Offline"}</Pill>
    </p>
  );
}

function RetagSelect({ item, rooms, extraNames }: { item: TimelineItem; rooms: Room[]; extraNames: string[] }) {
  const router = useRouter();
  const id = useId();
  const value = item.roomId ? `id:${item.roomId}` : item.roomName ? `name:${item.roomName}` : "";
  return (
    <span className="inline-flex items-center gap-2">
      <Label htmlFor={id} className="text-sm text-muted-foreground">
        Room
      </Label>
      <select
        id={id}
        value={value}
        className="h-11 max-w-48 rounded-md border border-input bg-card px-3 text-sm"
        onChange={async (e) => {
          const v = e.target.value;
          const t = v.startsWith("id:") ? { roomId: v.slice(3), roomName: "" } : { roomId: "", roomName: v.startsWith("name:") ? v.slice(5) : "" };
          const r = await retagVisitItem({ itemId: item.id, ...t }).catch(() => null);
          if (!r?.ok) toast.error(r && "formError" in r ? r.formError : "That did not work. Check your connection and try again.");
          router.refresh();
        }}
      >
        <option value="">No Room</option>
        {rooms.map((r) => (
          <option key={r.id} value={`id:${r.id}`}>
            {r.name}
          </option>
        ))}
        {extraNames.map((n) => (
          <option key={n} value={`name:${n}`}>
            {n}
          </option>
        ))}
      </select>
    </span>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} role="alert" className="text-sm font-medium text-destructive">
      {message}
    </p>
  ) : null;
}

function NoteForm({ onSave }: { onSave: (text: string) => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  return (
    <form
      className="grid gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = visitNoteSchema.shape.text.safeParse(text);
        if (!parsed.success) return setError(parsed.error.issues[0].message);
        setError(undefined);
        onSave(parsed.data);
        setText("");
      }}
    >
      <Label htmlFor={id}>Note</Label>
      <Textarea id={id} value={text} rows={4} maxLength={4000} className="min-h-28" aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onChange={(e) => setText(e.target.value)} />
      <FieldError id={`${id}-error`} message={error} />
      <Button type="submit" size="lg" className="justify-self-start">
        Save Note
      </Button>
    </form>
  );
}

function MeasurementForm({ onSave }: { onSave: (label: string, metres: string) => void }) {
  const id = useId();
  const [label, setLabel] = useState("");
  const [metres, setMetres] = useState("");
  const [errors, setErrors] = useState<{ label?: string; metres?: string }>({});
  return (
    <form
      className="grid gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = visitMeasurementSchema.pick({ label: true, metres: true }).safeParse({ label, metres });
        if (!parsed.success) {
          const f = z.flattenError(parsed.error).fieldErrors;
          return setErrors({ label: f.label?.[0], metres: f.metres?.[0] });
        }
        setErrors({});
        onSave(parsed.data.label, parsed.data.metres.replace(",", ".").replace(/\s*m.*$/i, ""));
        setLabel("");
        setMetres("");
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-label`}>What You Measured</Label>
          <Input id={`${id}-label`} value={label} maxLength={80} autoComplete="off" placeholder="Length, Width, Ceiling Height or Window Width" aria-invalid={Boolean(errors.label)} onChange={(e) => setLabel(e.target.value)} />
          <FieldError id={`${id}-label-error`} message={errors.label} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-metres`}>Metres</Label>
          <Input id={`${id}-metres`} value={metres} inputMode="decimal" autoComplete="off" placeholder="4.2" aria-invalid={Boolean(errors.metres)} onChange={(e) => setMetres(e.target.value)} />
          <FieldError id={`${id}-metres-error`} message={errors.metres} />
        </div>
      </div>
      <Button type="submit" size="lg" className="justify-self-start">
        Save Measurement
      </Button>
    </form>
  );
}

function VoiceRecorder({ onDone }: { onDone: (blob: Blob, seconds: number) => void }) {
  const [seconds, setSeconds] = useState(0);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsed = useRef(0);

  const stop = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (recorder.current?.state === "recording") recorder.current.stop();
    setRecording(false);
  }, []);
  useEffect(() => stop, [stop]);

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error("This browser cannot record audio. Type a note instead.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      toast.error("Allow microphone access in your browser settings to record voice notes.");
      return;
    }
    const mimeType = recorderTypes.find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: baseMediaType(rec.mimeType || mimeType || "audio/webm") });
      if (blob.size > 0 && elapsed.current >= 1) onDone(blob, elapsed.current);
      else toast.error("That recording was too short. Hold on a moment longer before stopping.");
    };
    recorder.current = rec;
    elapsed.current = 0;
    setSeconds(0);
    rec.start(1000);
    setRecording(true);
    timer.current = setInterval(() => {
      elapsed.current += 1;
      setSeconds(elapsed.current);
      if (elapsed.current >= MAX_RECORDING_SECONDS) stop();
    }, 1000);
  };

  return (
    <div className="flex flex-wrap items-center gap-5">
      {recording ? (
        <Button type="button" size="lg" variant="destructive" onClick={stop}>
          <Square aria-hidden className="size-4" />
          Stop Recording
        </Button>
      ) : (
        <Button type="button" size="lg" onClick={start}>
          <Mic aria-hidden className="size-4" />
          Start Recording
        </Button>
      )}
      <p role="timer" aria-live="off" className="text-2xl font-medium tabular-nums">
        {clock(seconds)}
      </p>
      <Hint>{recording ? "Recording. Speak normally; up to 10 minutes." : "Talk through what you see and what the client says."}</Hint>
    </div>
  );
}

const Hint = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;
