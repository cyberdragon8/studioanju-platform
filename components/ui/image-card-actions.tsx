"use client";

import { Camera, Download, Ellipsis, ImagePlus, LayoutTemplate, Maximize2, Pencil, Plus, Star, SwatchBook, Trash2, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { actionLabels, planImageActions, type ImageActionKind, type ImageCardContext } from "@/lib/ui/image-card-actions";
import { cn } from "@/lib/utils";

/**
 * One quick action on a picture card. Give it one way to act:
 * - `image` opens the picture full screen (View),
 * - `href` goes to a page (Edit, View a product) or, with `download`, saves the file,
 * - `onSelect` runs something on the spot (Favourite, Add to Room),
 * - `rooms` and `onMove` list the rooms to move the picture to,
 * - `confirm` asks once more in a small box under the buttons before deleting.
 */
export type ImageCardAction = {
  kind: ImageActionKind;
  /** Replaces the usual name, such as Remove From Scheme instead of Delete. */
  label?: string;
  image?: { src: string; alt: string };
  href?: string;
  /** A file name to save the picture as. With this, `href` downloads instead of opening. */
  download?: string;
  onSelect?: () => void | Promise<unknown>;
  /** For an on or off action such as Favourite. A pressed button stays in view. */
  pressed?: boolean;
  rooms?: { id: string; name: string }[];
  currentRoomId?: string;
  onMove?: (roomId: string) => void | Promise<unknown>;
  confirm?: { message: string; confirmLabel?: string; onConfirm: () => void | Promise<unknown> };
  /** A small panel that opens under the button, such as the quick Add to Room picker. Given a way to close it. */
  panel?: (close: () => void) => ReactNode;
};

const icons: Record<ImageActionKind, LucideIcon> = {
  view: Maximize2,
  edit: Pencil,
  move: LayoutTemplate,
  style: SwatchBook,
  render: Camera,
  download: Download,
  favourite: Star,
  addToRoom: Plus,
  inspiration: ImagePlus,
  delete: Trash2,
};

/** Put this on the card that holds the picture, so the buttons show when the card is hovered or has focus. */
export const imageCardHost = "group/image relative";

const chip = {
  dark: "bg-black/45 text-white ring-white/20 hover:bg-black/65 focus-visible:outline-white",
  light: "bg-white/80 text-neutral-900 ring-black/10 hover:bg-white focus-visible:outline-neutral-900",
};
const button =
  "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full shadow-sm ring-1 backdrop-blur-md transition-[opacity,background-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-60 pointer-coarse:size-7 [&_svg]:size-4 pointer-coarse:[&_svg]:size-3.5";
// On a mouse or trackpad the buttons wait for hover or focus. On a touch screen they always show.
const tucked = "pointer-fine:opacity-0 pointer-fine:group-hover/image:opacity-100 pointer-fine:group-focus-within/image:opacity-100";

const nameOf = (a: ImageCardAction) => a.label ?? (a.kind === "favourite" && a.pressed ? "Remove From Favourites" : actionLabels[a.kind]);

/**
 * Round icon buttons over the top right of a picture: View, Edit, Delete and the like, chosen per kind of picture.
 * At most three show; the rest sit in a More menu. Each has a tooltip and a name that includes the picture's name.
 * Place it inside a card marked with `imageCardHost`, beside (not inside) the card's own link, so the card still
 * opens on click.
 */
export function ImageCardActions({ context, name, actions, tone = "dark", className }: { context: ImageCardContext; name: string; actions: ImageCardAction[]; tone?: "dark" | "light"; className?: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [confirming, setConfirming] = useState<ImageCardAction | null>(null);
  const [busy, setBusy] = useState(false);
  const viewer = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const byKind = new Map(actions.map((a) => [a.kind, a]));
  const plan = planImageActions(context, actions.map((a) => a.kind));
  const visible = plan.visible.map((k) => byKind.get(k)!);
  const overflow = plan.overflow.map((k) => byKind.get(k)!);
  const viewImage = byKind.get("view")?.image;
  const held = menuOpen || panelOpen || Boolean(confirming) || busy;

  // A click outside the confirm box, or Escape, closes it without deleting.
  useEffect(() => {
    if (!confirming) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setConfirming(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirming(null);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [confirming]);

  if (!actions.length) return null;

  const run = async (fn: () => void | Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const act = (a: ImageCardAction) => {
    if (a.confirm) return setConfirming(a);
    if (a.image) return viewer.current?.showModal();
    if (a.onSelect) return void run(a.onSelect);
  };

  const look = (a?: ImageCardAction) => cn(button, chip[tone], !held && !a?.pressed && tucked);

  function iconButton(a: ImageCardAction) {
    const Icon = icons[a.kind];
    const label = nameOf(a);
    const glyph = <Icon aria-hidden strokeWidth={1.8} fill={a.kind === "favourite" && a.pressed ? "currentColor" : "none"} />;
    let render: ReactElement | undefined;
    if (a.kind === "move") {
      return (
        <DropdownMenu onOpenChange={setMenuOpen}>
          <Tooltip>
            <TooltipTrigger render={<DropdownMenuTrigger aria-label={`${label}: ${name}`} className={look(a)} />}>{glyph}</TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-auto min-w-52">
            {moveItems(a)}
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    if (a.panel) {
      const panel = a.panel;
      return (
        <Popover open={panelOpen} onOpenChange={setPanelOpen}>
          <Tooltip>
            <TooltipTrigger render={<PopoverTrigger aria-label={`${label}: ${name}`} className={look(a)} />}>{glyph}</TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
          <PopoverContent align="end" aria-label={`${label}: ${name}`} className="w-80 p-3">
            {panelOpen ? panel(() => setPanelOpen(false)) : null}
          </PopoverContent>
        </Popover>
      );
    }
    if (a.href && !a.confirm && !a.image) render = a.download ? <a href={a.href} rel="noreferrer noopener" download={a.download} /> : <Link href={a.href} />;
    return (
      <Tooltip>
        <TooltipTrigger
          aria-label={`${label}: ${name}`}
          aria-pressed={a.kind === "favourite" ? Boolean(a.pressed) : undefined}
          aria-haspopup={a.confirm ? "dialog" : a.image ? "dialog" : undefined}
          aria-expanded={a.confirm ? confirming === a : undefined}
          disabled={busy && !render}
          render={render ?? <button type="button" />}
          className={look(a)}
          onClick={render ? undefined : () => act(a)}
        >
          {glyph}
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  }

  function moveItems(a: ImageCardAction) {
    return (
      <DropdownMenuGroup>
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={a.currentRoomId ?? ""} onValueChange={(v) => String(v) !== (a.currentRoomId ?? "") && a.onMove && void run(() => a.onMove!(String(v)))}>
          {[{ id: "", name: "Whole Project" }, ...(a.rooms ?? [])].map((r) => (
            <DropdownMenuRadioItem key={r.id || "whole"} value={r.id} className="min-h-9 pr-9">
              {r.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
    );
  }

  function menuEntry(a: ImageCardAction) {
    const Icon = icons[a.kind];
    const label = nameOf(a);
    const inner = (
      <>
        <Icon aria-hidden strokeWidth={1.8} fill={a.kind === "favourite" && a.pressed ? "currentColor" : "none"} />
        {label}
      </>
    );
    if (a.kind === "move") {
      return (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="min-h-9">{inner}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-52">
            {moveItems(a)}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      );
    }
    const linkTo = a.href && !a.confirm && !a.image ? (a.download ? <a href={a.href} rel="noreferrer noopener" download={a.download} /> : <Link href={a.href} />) : undefined;
    return (
      <DropdownMenuItem className="min-h-9" variant={a.kind === "delete" ? "destructive" : "default"} render={linkTo} onClick={linkTo ? undefined : () => act(a)}>
        {inner}
      </DropdownMenuItem>
    );
  }

  return (
    <div
      ref={box}
      data-slot="image-card-actions"
      className={cn("absolute right-2 top-2 z-10 flex items-center gap-1.5 pointer-coarse:right-1.5 pointer-coarse:top-1.5 pointer-coarse:gap-1", className)}
      onClick={(e) => e.stopPropagation()}
    >
      {visible.map((a) => (
        <span key={a.kind} className="contents">
          {iconButton(a)}
        </span>
      ))}
      {overflow.length ? (
        <DropdownMenu onOpenChange={setMenuOpen}>
          <Tooltip>
            <TooltipTrigger render={<DropdownMenuTrigger aria-label={`More Actions: ${name}`} className={look()} />}>
              <Ellipsis aria-hidden strokeWidth={1.8} />
            </TooltipTrigger>
            <TooltipContent>More Actions</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-auto min-w-52">
            {overflow.map((a) => (
              <span key={a.kind} className="contents">
                {a.kind === "delete" && overflow.length > 1 ? <DropdownMenuSeparator /> : null}
                {menuEntry(a)}
              </span>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      {confirming?.confirm ? (
        <div role="alertdialog" aria-label={`${nameOf(confirming)}: ${name}`} className="absolute right-0 top-full z-30 mt-1.5 grid w-60 gap-2.5 rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10">
          <p className="leading-snug">{confirming.confirm.message}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              className="inline-flex h-8 cursor-pointer items-center rounded-md bg-destructive/10 px-3 text-[13px] font-medium text-destructive hover:bg-destructive/20 disabled:opacity-60 dark:bg-destructive/20 pointer-coarse:h-10"
              onClick={async () => {
                const c = confirming.confirm!;
                await run(c.onConfirm);
                setConfirming(null);
              }}
            >
              {busy ? "Working" : (confirming.confirm.confirmLabel ?? nameOf(confirming))}
            </button>
            <button type="button" autoFocus className="inline-flex h-8 cursor-pointer items-center rounded-md px-3 text-[13px] font-medium hover:bg-muted pointer-coarse:h-10" onClick={() => setConfirming(null)}>
              Keep
            </button>
          </div>
        </div>
      ) : null}

      {viewImage ? (
        <dialog ref={viewer} aria-label={`${name}, full screen`} className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/95 p-0 backdrop:bg-black/80" onClick={(e) => e.target === e.currentTarget && viewer.current?.close()}>
          <div className="flex h-full flex-col">
            <div className="flex justify-end p-3">
              <button type="button" onClick={() => viewer.current?.close()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md px-3 text-sm font-medium text-white hover:bg-white/10">
                <X aria-hidden className="size-5" />
                Close
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- private files are served by our own routes */}
            <img src={viewImage.src} alt={viewImage.alt} loading="lazy" className="mx-auto min-h-0 flex-1 object-contain p-4" />
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
