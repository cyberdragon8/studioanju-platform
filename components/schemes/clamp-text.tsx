"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Text cut to three lines, with Read More to show the rest. Read More only shows when something was cut. */
export function ClampText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => setCut(el.scrollHeight > el.clientHeight + 1);
    check();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [open, text]);
  return (
    <div className={className}>
      <p ref={ref} className={cn("text-sm leading-relaxed text-muted-foreground", !open && "line-clamp-3")}>
        {text}
      </p>
      {cut || open ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="mt-1 cursor-pointer text-[13px] font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
          {open ? "Read Less" : "Read More"}
        </button>
      ) : null}
    </div>
  );
}
