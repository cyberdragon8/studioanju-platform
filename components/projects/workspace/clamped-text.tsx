"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Long text cut to a few lines, with Read More to open the rest. Short text shows in full with no button.
 * The whole text is always in the page, so it can be searched and read out.
 */
export function ClampedText({ text, lines = 4, className }: { text: string; lines?: 3 | 4 | 5 | 6; className?: string }) {
  const id = useId();
  const box = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const clamp = { 3: "line-clamp-3", 4: "line-clamp-4", 5: "line-clamp-5", 6: "line-clamp-6" }[lines];

  // Only offer Read More when the text really runs past the lines shown.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 1);
    check();
    const watcher = new ResizeObserver(check);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [text]);

  return (
    <div className={className}>
      <p ref={box} id={id} className={cn("whitespace-pre-line leading-relaxed", !open && clamp)}>
        {text}
      </p>
      {long || open ? (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className="mt-1.5 text-sm font-medium underline underline-offset-4">
          {open ? "Show Less" : "Read More"}
        </button>
      ) : null}
    </div>
  );
}
