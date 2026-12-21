"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const link = "inline-flex items-center text-sm underline underline-offset-4 pointer-coarse:min-h-11 disabled:text-muted-foreground disabled:no-underline";

/**
 * A text button that asks once more before doing something that cannot be undone. The first press shows a short
 * line saying what will be lost, then a Confirm button and a Keep button below it. Keep has focus and the line
 * pushes the buttons down, so a second press of Enter or a double tap does not confirm by accident.
 */
export function ConfirmInline({
  label,
  ariaLabel,
  confirmLabel,
  keepLabel = "Keep",
  message,
  onConfirm,
  className,
  triggerClassName,
  triggerIcon,
}: {
  label: string;
  ariaLabel?: string;
  confirmLabel: string;
  keepLabel?: string;
  message?: ReactNode;
  onConfirm: () => Promise<unknown> | void;
  className?: string;
  triggerClassName?: string;
  /** An icon before the label, for a trigger styled as a small button rather than a text link. */
  triggerIcon?: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!asking) {
    return (
      <button
        type="button"
        className={cn(link, triggerClassName)}
        aria-label={ariaLabel}
        onClick={() => setAsking(true)}
      >
        {triggerIcon}
        {label}
      </button>
    );
  }
  return (
    <span role="group" aria-label={ariaLabel ?? label} className={cn("inline-flex basis-full flex-wrap items-center gap-x-5 gap-y-1", className)}>
      {message ? <span className="w-full text-sm text-muted-foreground">{message}</span> : null}
      <button
        type="button"
        disabled={busy}
        className={cn(link, "font-medium text-destructive")}
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setAsking(false);
          }
        }}
      >
        {busy ? "Working" : confirmLabel}
      </button>
      <button type="button" autoFocus className={link} onClick={() => setAsking(false)}>
        {keepLabel}
      </button>
    </span>
  );
}
