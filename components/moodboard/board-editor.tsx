"use client";

import { ArrowDownToLine, BringToFront, Download, Grid3x3, Minus, Plus, Redo2, SendToBack, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { saveMoodboard } from "@/app/(app)/projects/moodboard-actions";
import { ImageCardActions, imageCardHost } from "@/components/ui/image-card-actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  BOARD_WIDTH,
  GRID,
  MAX_ITEMS,
  addItem,
  aspects,
  backgrounds,
  boardHeight,
  bringForward,
  createHistory,
  fitToAspect,
  moveItems,
  record,
  redo,
  removeItems,
  resizeItem,
  rotationTowards,
  sendBackward,
  undo,
  type BoardDoc,
  type Corner,
  type MoodboardAspect,
  type MoodboardItem,
} from "@/lib/moodboards/layout";
import { cn } from "@/lib/utils";
import { BoardItemContent, itemBox, type BoardImages } from "./board-view";

type Tray = {
  images: { id: string; alt: string }[];
  products: { id: string; name: string; item: string; roomName: string; image: string | null }[];
  palette: { hex: string; name: string }[];
};

type Props = { projectId: string; roomId: string | null; initial: BoardDoc; saved: boolean; images: BoardImages; tray: Tray; pdfHref: string; boardName: string };

type Gesture =
  | { kind: "move"; pointerId: number; startX: number; startY: number; ids: string[]; base: BoardDoc }
  | { kind: "resize"; pointerId: number; startX: number; startY: number; id: string; corner: Corner; base: BoardDoc }
  | { kind: "rotate"; pointerId: number; id: string; base: BoardDoc };

type SaveState = "saved" | "saving" | "pending" | "error" | "new";
const saveText: Record<SaveState, string> = { saved: "All Changes Saved", saving: "Saving", pending: "Saving Shortly", error: "Could Not Save, Trying Again", new: "Not Saved Yet" };

const textColours = [
  { value: "", label: "Automatic" },
  { value: "#1a1714", label: "Ink" },
  { value: "#f6f2ec", label: "Linen" },
  { value: "#c4453f", label: "Terracotta" },
  { value: "#5f574e", label: "Stone" },
];

const corners: { corner: Corner; className: string; label: string }[] = [
  { corner: "nw", className: "left-0 top-0 cursor-nwse-resize", label: "top left" },
  { corner: "ne", className: "left-full top-0 cursor-nesw-resize", label: "top right" },
  { corner: "sw", className: "left-0 top-full cursor-nesw-resize", label: "bottom left" },
  { corner: "se", className: "left-full top-full cursor-nwse-resize", label: "bottom right" },
];

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
const clampZoom = (z: number) => Math.min(4, Math.max(0.5, Math.round(z * 100) / 100));

function itemLabel(item: MoodboardItem, tray: Tray) {
  if (item.kind === "inspiration") return `Image: ${tray.images.find((i) => i.id === item.refId)?.alt ?? "inspiration"}`;
  if (item.kind === "product") return `Product: ${tray.products.find((p) => p.id === item.refId)?.name ?? "selected product"}`;
  if (item.kind === "swatch") return `Colour: ${item.text || item.colour}`;
  return `Text: ${item.text || "empty label"}`;
}

export function BoardEditor({ projectId, roomId, initial, saved, images, tray, pdfHref, boardName }: Props) {
  const [history, setHistory] = useState(() => createHistory<BoardDoc>(initial));
  // The board while a finger or mouse is still moving something. Recorded in the history when it lets go.
  const [draft, setDraftState] = useState<BoardDoc | null>(null);
  const draftRef = useRef<BoardDoc | null>(null);
  const setDraft = (next: BoardDoc | null) => {
    draftRef.current = next;
    setDraftState(next);
  };
  const doc = draft ?? history.present;
  const [selected, setSelected] = useState<string[]>([]);
  const [snapOn, setSnapOn] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [fitWidth, setFitWidth] = useState(0);
  const [save, setSave] = useState<SaveState>(saved ? "saved" : "new");
  const [tab, setTab] = useState<"images" | "products" | "colours" | "text">("images");
  const [label, setLabel] = useState("");
  const viewport = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number; midX: number; midY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const ratios = useRef(new Map<string, number>());

  const height = boardHeight(doc.aspect);
  const commit = useCallback((next: BoardDoc) => setHistory((h) => record(h, next)), []);
  const change = (fn: (d: BoardDoc) => BoardDoc) => commit(fn(history.present));

  // ----- Saving -----
  // The untouched opening board is never saved (an effect runs twice in development). Any later change,
  // including an undo then redo back to a board already saved, is saved again so the status always settles.
  const opening = useRef(initial);
  const saveSeq = useRef(0);
  useEffect(() => {
    const present = history.present;
    if (present === opening.current && saveSeq.current === 0) return;
    const seq = ++saveSeq.current;
    setSave("pending");
    let retry: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      if (seq !== saveSeq.current) return;
      setSave("saving");
      const result = await saveMoodboard(projectId, roomId, present).catch(() => ({ ok: false as const, formError: "" }));
      if (seq !== saveSeq.current) return;
      if (result.ok) {
        setSave("saved");
      }
      else {
        setSave("error");
        retry = setTimeout(run, 5000);
      }
    };
    const timer = setTimeout(run, 700);
    return () => {
      clearTimeout(timer);
      if (retry) clearTimeout(retry);
    };
  }, [history.present, projectId, roomId]);

  // ----- Fitting the board to the screen -----
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => {
      const maxHeight = Math.max(320, window.innerHeight * 0.72);
      setFitWidth(Math.min(el.clientWidth - 2, (maxHeight * BOARD_WIDTH) / height));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [height]);

  // The wheel and the trackpad scroll the page, as anywhere else. Only Ctrl or Cmd with the wheel zooms the board,
  // and a trackpad pinch arrives as a wheel event with Ctrl held, so it zooms too. Either has to be cancelled
  // before the browser zooms the whole page.
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z * Math.exp(-e.deltaY / 200)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // ----- Pointer gestures: drag, resize, rotate, pinch -----
  const unitsAt = (clientX: number, clientY: number) => {
    const rect = board.current!.getBoundingClientRect();
    const scale = BOARD_WIDTH / rect.width;
    return { x: (clientX - rect.left) * scale, y: (clientY - rect.top) * scale, scale };
  };

  function startPinch() {
    const [a, b] = [...pointers.current.values()];
    const el = viewport.current!;
    pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom, midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2, scrollLeft: el.scrollLeft, scrollTop: el.scrollTop };
    gesture.current = null;
    setDraft(null);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewport.current?.setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) return startPinch();
    if (pointers.current.size > 2 || (e.pointerType === "mouse" && e.button !== 0)) return;
    const target = e.target as HTMLElement;
    const handle = target.closest<HTMLElement>("[data-handle]");
    const itemEl = target.closest<HTMLElement>("[data-item-id]");
    const base = history.present;
    if (handle && selected.length === 1) {
      e.preventDefault();
      const id = selected[0];
      const which = handle.dataset.handle!;
      gesture.current = which === "rotate" ? { kind: "rotate", pointerId: e.pointerId, id, base } : { kind: "resize", pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, id, corner: which as Corner, base };
      return;
    }
    if (itemEl) {
      e.preventDefault();
      const id = itemEl.dataset.itemId!;
      let ids: string[];
      if (e.shiftKey) {
        ids = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
        setSelected(ids);
        if (!ids.includes(id)) return;
      } else {
        ids = selected.includes(id) ? selected : [id];
        setSelected(ids);
      }
      itemEl.focus({ preventScroll: true });
      gesture.current = { kind: "move", pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, ids, base };
      return;
    }
    if (target.closest("[data-board]") && !e.shiftKey) setSelected([]);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const p = pinch.current;
      setZoom(clampZoom((p.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / p.distance));
      const el = viewport.current!;
      el.scrollLeft = p.scrollLeft - ((a.x + b.x) / 2 - p.midX);
      el.scrollTop = p.scrollTop - ((a.y + b.y) / 2 - p.midY);
      return;
    }
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId || !board.current) return;
    const { scale } = unitsAt(e.clientX, e.clientY);
    if (g.kind === "move") {
      setDraft({ ...g.base, items: moveItems(g.base.items, g.ids, (e.clientX - g.startX) * scale, (e.clientY - g.startY) * scale, g.base.aspect, snapOn) });
    } else if (g.kind === "resize") {
      const item = g.base.items.find((i) => i.id === g.id);
      if (!item) return;
      // Work in the item's own direction, so a turned item resizes along its sides.
      const angle = (-item.rotation * Math.PI) / 180;
      const sx = (e.clientX - g.startX) * scale;
      const sy = (e.clientY - g.startY) * scale;
      const dx = sx * Math.cos(angle) - sy * Math.sin(angle);
      const dy = sx * Math.sin(angle) + sy * Math.cos(angle);
      const picture = item.kind === "inspiration" || item.kind === "product";
      const next = resizeItem(item, g.corner, dx, dy, { aspect: g.base.aspect, keepRatio: picture !== e.shiftKey, snapOn });
      setDraft({ ...g.base, items: g.base.items.map((i) => (i.id === g.id ? next : i)) });
    } else {
      const item = g.base.items.find((i) => i.id === g.id);
      if (!item) return;
      const { x, y } = unitsAt(e.clientX, e.clientY);
      const rotation = rotationTowards(item, x, y, snapOn);
      setDraft({ ...g.base, items: g.base.items.map((i) => (i.id === g.id ? { ...i, rotation } : i)) });
    }
  }

  function onPointerEnd(e: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    const finished = draftRef.current;
    setDraft(null);
    if (finished && e.type !== "pointercancel") commit(finished);
  }

  // ----- Commands -----
  const selection = selected.filter((id) => doc.items.some((i) => i.id === id));
  const one = selection.length === 1 ? doc.items.find((i) => i.id === selection[0]) : undefined;
  const nudge = (dx: number, dy: number) => change((d) => ({ ...d, items: moveItems(d.items, selection, dx, dy, d.aspect) }));
  const remove = () => {
    if (!selection.length) return;
    change((d) => ({ ...d, items: removeItems(d.items, selection) }));
    setSelected([]);
  };
  const forward = () => selection.length && change((d) => ({ ...d, items: bringForward(d.items, selection) }));
  const backward = () => selection.length && change((d) => ({ ...d, items: sendBackward(d.items, selection) }));
  const doUndo = () => {
    setDraft(null);
    setHistory(undo);
  };
  const doRedo = () => {
    setDraft(null);
    setHistory(redo);
  };
  const full = doc.items.length >= MAX_ITEMS;
  const add = (item: Omit<MoodboardItem, "x" | "y" | "z">) => {
    if (full) return;
    const items = addItem(history.present.items, item, history.present.aspect);
    commit({ ...history.present, items });
    setSelected([items[items.length - 1].id]);
  };
  const addPicture = (kind: "inspiration" | "product", refId: string) => {
    const ratio = kind === "inspiration" ? (ratios.current.get(refId) ?? 4 / 3) : 1;
    const w = kind === "product" ? 220 : ratio >= 1 ? 300 : Math.round(300 * ratio);
    add({ id: newId(), kind, refId, w, h: Math.round(w / ratio), rotation: 0 });
  };
  const addLabel = () => {
    const text = label.trim();
    if (!text) return;
    const lines = text.split("\n").length;
    add({ id: newId(), kind: "text", refId: null, w: 420, h: Math.min(400, 56 * lines), rotation: 0, text });
    setLabel("");
  };
  const setAspect = (aspect: MoodboardAspect) => aspect !== history.present.aspect && change((d) => ({ ...d, aspect, items: fitToAspect(d.items, aspect) }));
  const updateOne = (patch: Partial<MoodboardItem>, final: boolean) => {
    if (!one) return;
    const base = draft ?? history.present;
    const next = { ...base, items: base.items.map((i) => (i.id === one.id ? { ...i, ...patch } : i)) };
    if (final) {
      setDraft(null);
      commit(next);
    } else setDraft(next);
  };

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (isTyping(e.target)) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key === "z") {
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
      return;
    }
    if (mod && key === "y") {
      e.preventDefault();
      return doRedo();
    }
    if (mod && key === "a") {
      e.preventDefault();
      return setSelected(doc.items.map((i) => i.id));
    }
    if (e.key === "Escape") return setSelected([]);
    if (!selection.length) return;
    const step = e.shiftKey ? GRID * 5 : snapOn ? GRID : 1;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      nudge(...moves[e.key]);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove();
    } else if (e.key === "]") forward();
    else if (e.key === "[") backward();
  }

  const width = fitWidth ? fitWidth * zoom : undefined;
  const ordered = [...doc.items].sort((a, b) => a.z - b.z);
  const toolButton = "size-11 pointer-fine:size-9";

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]" onKeyDown={onKeyDown}>
      <div className="min-w-0">
        <div role="toolbar" aria-label="Board tools" className="mb-3 flex flex-wrap items-center gap-1 rounded-xl bg-card p-1.5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <Button variant="ghost" size="icon" className={toolButton} aria-label="Undo" title="Undo (Cmd Z)" disabled={!history.past.length} onClick={doUndo}>
            <Undo2 aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" className={toolButton} aria-label="Redo" title="Redo (Shift Cmd Z)" disabled={!history.future.length} onClick={doRedo}>
            <Redo2 aria-hidden />
          </Button>
          <span aria-hidden className="mx-1 h-6 w-px bg-border" />
          <Button variant="ghost" size="icon" className={toolButton} aria-label="Bring Forward" title="Bring Forward (])" disabled={!selection.length} onClick={forward}>
            <BringToFront aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" className={toolButton} aria-label="Send Backward" title="Send Backward ([)" disabled={!selection.length} onClick={backward}>
            <SendToBack aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" className={toolButton} aria-label="Delete" title="Delete" disabled={!selection.length} onClick={remove}>
            <Trash2 aria-hidden />
          </Button>
          <span aria-hidden className="mx-1 h-6 w-px bg-border" />
          <Button variant="ghost" size="icon" className={cn(toolButton, snapOn && "bg-muted")} aria-label="Snap to Grid" aria-pressed={snapOn} title="Snap to Grid" onClick={() => setSnapOn((s) => !s)}>
            <Grid3x3 aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" className={toolButton} aria-label="Zoom Out" onClick={() => setZoom((z) => clampZoom(z / 1.25))}>
            <Minus aria-hidden />
          </Button>
          <Button variant="ghost" size="sm" className="h-11 min-w-14 tabular-nums pointer-fine:h-9" aria-label="Fit Board to Screen" onClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
          </Button>
          <Button variant="ghost" size="icon" className={toolButton} aria-label="Zoom In" onClick={() => setZoom((z) => clampZoom(z * 1.25))}>
            <Plus aria-hidden />
          </Button>
          <p role="status" aria-live="polite" className="ml-auto px-2 text-sm text-muted-foreground">
            {saveText[save]}
          </p>
        </div>

        <div
          ref={viewport}
          // At its normal size the board is not a scroll box, so the wheel and one finger scroll the page. Zoomed
          // in, it can be panned, and a scroll that reaches its edge carries on to the page. Only the things on the
          // board take the finger for dragging.
          className={cn("relative rounded-xl bg-muted/60 p-px outline-none select-none [touch-action:pan-x_pan-y]", zoom > 1 ? "max-h-[78vh] overflow-auto" : "overflow-hidden")}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onLostPointerCapture={onPointerEnd}
        >
          <div
            ref={board}
            data-board
            role="group"
            aria-label={`${boardName}, ${doc.items.length} things on the board. Select one, then use the arrow keys to move it.`}
            className="relative mx-auto [container-type:inline-size]"
            style={{ width: width ?? "100%", aspectRatio: `${BOARD_WIDTH} / ${height}`, backgroundColor: doc.background, backgroundImage: snapOn ? `radial-gradient(circle, rgb(0 0 0 / 0.07) 1px, transparent 1px)` : undefined, backgroundSize: snapOn ? `${(GRID * 4) / 10}cqw ${(GRID * 4) / 10}cqw` : undefined }}
          >
            {ordered.map((item) => {
              const isSelected = selection.includes(item.id);
              return (
                <div
                  key={item.id}
                  data-item-id={item.id}
                  data-kind={item.kind}
                  data-x={item.x}
                  data-y={item.y}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  aria-label={itemLabel(item, tray)}
                  className={cn("absolute cursor-move touch-none outline-none", isSelected ? "ring-2 ring-brand" : "focus-visible:ring-2 focus-visible:ring-ring")}
                  style={itemBox(item, height)}
                  onFocus={() => {
                    if (pointers.current.size === 0 && !selected.includes(item.id)) setSelected([item.id]);
                  }}
                >
                  <span className="block size-full overflow-hidden">
                    <BoardItemContent item={item} images={images} background={doc.background} />
                  </span>
                  {isSelected && selection.length === 1 ? (
                    <>
                      {corners.map((c) => (
                        <span key={c.corner} data-handle={c.corner} aria-hidden className={cn("absolute z-10 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center pointer-fine:size-6", c.className)}>
                          <span className="size-3.5 rounded-full border-2 border-brand bg-white shadow" />
                        </span>
                      ))}
                      <span data-handle="rotate" aria-hidden title="Turn" className="absolute left-1/2 top-0 z-10 flex size-11 -translate-x-1/2 -translate-y-[130%] cursor-grab items-center justify-center pointer-fine:size-7">
                        <span className="size-3.5 rounded-full border-2 border-brand bg-brand/20 shadow" />
                      </span>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
        <p className="mt-2 text-[13px] text-muted-foreground">Drag to move. Pull a corner to resize and the top handle to turn. Shift selects more than one. Hold Ctrl or Cmd and scroll, pinch, or use the zoom buttons to look closer.</p>
      </div>

      <aside aria-label="Board settings and things to add" className="grid content-start gap-5">
        <section className="rounded-xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <h2 className="text-base">Board</h2>
          <fieldset className="mt-3">
            <legend className="text-sm font-medium">Shape</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {aspects.map((a) => (
                <Button key={a.value} variant={doc.aspect === a.value ? "default" : "outline"} size="sm" className="h-11 pointer-fine:h-9" aria-pressed={doc.aspect === a.value} onClick={() => setAspect(a.value)}>
                  {a.label}
                </Button>
              ))}
            </div>
          </fieldset>
          <fieldset className="mt-4">
            <legend className="text-sm font-medium">Background</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {backgrounds.map((b) => (
                <button
                  key={b.value}
                  type="button"
                  aria-label={b.label}
                  aria-pressed={doc.background === b.value}
                  title={b.label}
                  onClick={() => doc.background !== b.value && change((d) => ({ ...d, background: b.value }))}
                  className={cn("size-11 rounded-full ring-1 ring-foreground/15 transition-shadow pointer-fine:size-9", doc.background === b.value && "ring-2 ring-foreground ring-offset-2 ring-offset-card")}
                  style={{ backgroundColor: b.value }}
                />
              ))}
            </div>
          </fieldset>
          <a href={pdfHref} download className="mt-5 inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground pointer-fine:h-10">
            <Download aria-hidden className="size-4" />
            Download PDF
          </a>
        </section>

        {one && (one.kind === "text" || one.kind === "swatch") ? (
          <section className="rounded-xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            <h2 className="text-base">{one.kind === "text" ? "Text" : "Colour"}</h2>
            <label className="mt-3 grid gap-1.5 text-sm font-medium">
              {one.kind === "text" ? "Words" : "Colour Name"}
              <Textarea rows={one.kind === "text" ? 3 : 1} maxLength={400} value={one.text ?? ""} onChange={(e) => updateOne({ text: e.target.value }, false)} onBlur={(e) => updateOne({ text: e.target.value }, true)} />
            </label>
            {one.kind === "text" ? (
              <fieldset className="mt-3">
                <legend className="text-sm font-medium">Text Colour</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {textColours.map((c) => (
                    <Button key={c.label} variant={(one.colour ?? "") === c.value ? "default" : "outline"} size="sm" className="h-11 pointer-fine:h-9" aria-pressed={(one.colour ?? "") === c.value} onClick={() => updateOne({ colour: c.value || undefined }, true)}>
                      {c.label}
                    </Button>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </section>
        ) : null}

        <section className="rounded-xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <h2 className="text-base">Add to the Board</h2>
          {full ? <p className="mt-2 text-sm text-muted-foreground">The board is full. Remove something to add more.</p> : null}
          <div role="tablist" aria-label="What to add" className="mt-2 grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
            {(
              [
                ["images", "Images"],
                ["products", "Products"],
                ["colours", "Colours"],
                ["text", "Text"],
              ] as const
            ).map(([value, name]) => (
              <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)} className={cn("h-11 cursor-pointer rounded-md px-1 text-[13px] transition-colors pointer-fine:h-8", tab === value ? "bg-card font-semibold text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {name}
              </button>
            ))}
          </div>

          <div role="tabpanel" className="mt-3">
            {tab === "images" ? (
              tray.images.length ? (
                <ul className="grid grid-cols-3 gap-2">
                  {tray.images.map((img) => (
                    <li key={img.id} className={imageCardHost}>
                      <button type="button" disabled={full} onClick={() => addPicture("inspiration", img.id)} aria-label={`Add image: ${img.alt}`} className="block aspect-square w-full overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10 hover:ring-foreground/40 disabled:opacity-50">
                        {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
                        <img
                          src={images[img.id] ?? ""}
                          alt=""
                          loading="lazy"
                          className="size-full object-cover"
                          onLoad={(e) => {
                            const el = e.currentTarget;
                            if (el.naturalWidth && el.naturalHeight) ratios.current.set(img.id, el.naturalWidth / el.naturalHeight);
                          }}
                        />
                      </button>
                      <ImageCardActions
                        context="moodboard"
                        name={img.alt}
                        className="right-1 top-1 gap-1"
                        actions={[
                          { kind: "view", image: { src: images[img.id] ?? "", alt: img.alt } },
                          { kind: "edit", href: `/projects/${projectId}/inspiration/${img.id}` },
                        ]}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No inspiration images are on the moodboard yet.</p>
              )
            ) : null}

            {tab === "products" ? (
              tray.products.length ? (
                <ul className="grid gap-2">
                  {tray.products.map((p) => (
                    <li key={p.id}>
                      <button type="button" disabled={full} onClick={() => addPicture("product", p.id)} className="flex min-h-11 w-full items-center gap-3 rounded-md p-1.5 text-left text-sm ring-1 ring-foreground/10 hover:ring-foreground/40 disabled:opacity-50">
                        <span className="size-12 shrink-0 overflow-hidden rounded-lg bg-white ring-1 ring-foreground/10">
                          {/* eslint-disable-next-line @next/next/no-img-element -- product pictures come from our route or the supplier */}
                          {p.image ? <img src={p.image} alt="" loading="lazy" className="size-full object-contain" /> : null}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{p.name}</span>
                          <span className="block truncate text-muted-foreground">
                            {p.item}, {p.roomName}
                          </span>
                        </span>
                        <span className="sr-only">Add to the board</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Products selected on the Selections page appear here.</p>
              )
            ) : null}

            {tab === "colours" ? (
              tray.palette.length ? (
                <ul className="grid grid-cols-2 gap-2">
                  {tray.palette.map((c) => (
                    <li key={c.hex + c.name}>
                      <button type="button" disabled={full} onClick={() => add({ id: newId(), kind: "swatch", refId: null, w: 120, h: 140, rotation: 0, colour: c.hex, text: c.name })} className="flex min-h-11 w-full items-center gap-2 rounded-md p-1.5 text-left text-sm ring-1 ring-foreground/10 hover:ring-foreground/40 disabled:opacity-50">
                        <span aria-hidden className="size-8 shrink-0 rounded-lg ring-1 ring-inset ring-foreground/10" style={{ backgroundColor: c.hex }} />
                        <span className="min-w-0 truncate">{c.name || c.hex}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Save a style profile with a colour palette to add its colours here.</p>
              )
            ) : null}

            {tab === "text" ? (
              <form
                className="grid gap-3"
                aria-label="Add text"
                onSubmit={(e) => {
                  e.preventDefault();
                  addLabel();
                }}
              >
                <label className="grid gap-1.5 text-sm font-medium">
                  Label Text
                  <Textarea rows={2} maxLength={400} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Warm, layered, coastal" />
                </label>
                <Button type="submit" variant="outline" className="h-11 justify-self-start pointer-fine:h-10" disabled={!label.trim() || full}>
                  <ArrowDownToLine aria-hidden />
                  Add Text
                </Button>
              </form>
            ) : null}
          </div>
        </section>
      </aside>
    </div>
  );
}
