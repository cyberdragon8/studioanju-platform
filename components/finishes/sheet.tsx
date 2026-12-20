"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * A slide-over from the right. It is a native dialog, so focus stays inside while it is open and Escape closes it.
 * On a phone it fills the screen.
 */
export function Sheet({ open, onClose, eyebrow, title, children }: { open: boolean; onClose: () => void; eyebrow?: string; title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Whether the page still wants the sheet open. Closing it from the page should not report back as the person closing it.
  const wanted = useRef(open);

  useEffect(() => {
    wanted.current = open;
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  // Following a link inside the sheet leaves this page in the background with the sheet still open, and an open
  // modal dialog stops every press on the page that replaces it. So the dialog is closed whenever the sheet goes away.
  useEffect(() => {
    const el = dialog.current;
    return () => {
      if (!el?.open) return;
      wanted.current = false;
      el.close();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={() => {
        if (wanted.current) onClose();
      }}
      onClick={(e) => {
        // A click on the dimmed backdrop closes the sheet.
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-xl bg-background p-0 text-foreground shadow-2xl backdrop:bg-foreground/35 open:flex open:flex-col sm:rounded-l-2xl"
    >
      {open ? (
        <>
          <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4 sm:px-8">
            <div className="min-w-0">
              {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
              <h2 id={titleId} className="mt-1 text-2xl leading-tight">
                {title}
              </h2>
            </div>
            <button type="button" onClick={() => dialog.current?.close()} className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <X aria-hidden className="size-5" />
              <span className="sr-only">Close</span>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 sm:px-8">{children}</div>
        </>
      ) : null}
    </dialog>
  );
}
