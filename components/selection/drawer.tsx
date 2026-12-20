"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A panel that slides in from the right over the schedule, so the table underneath stays where it was.
 * Focus moves into it, stays inside while it is open, and returns to what opened it. Escape or the dimmed
 * area closes it. On a phone it fills the screen.
 */
export function Drawer({ open, onClose, eyebrow, title, description, children, footer, wide }: { open: boolean; onClose: () => void; eyebrow?: string; title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-foreground/30 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-black/55" />
        <Dialog.Popup
          className={cn(
            "fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-background text-foreground shadow-2xl outline-none transition-transform duration-200 ease-out data-ending-style:translate-x-full data-starting-style:translate-x-full sm:rounded-l-2xl sm:ring-1 sm:ring-foreground/10 motion-reduce:transition-none",
            wide ? "sm:max-w-[46rem]" : "sm:max-w-[38rem]",
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-7">
            <div className="min-w-0">
              {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
              <Dialog.Title className="mt-0.5 font-heading text-[1.6rem] leading-tight">{title}</Dialog.Title>
              {description ? <Dialog.Description render={<div />} className="mt-1 text-sm text-muted-foreground">{description}</Dialog.Description> : null}
            </div>
            <Dialog.Close className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
              <X aria-hidden className="size-5" />
              <span className="sr-only">Close</span>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-5 sm:px-7">{children}</div>
          {footer ? <div className="border-t border-border px-5 py-3 sm:px-7">{footer}</div> : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
