"use client";

import { useId, useRef, useState } from "react";
import { PendingLine, useFilterNavigation } from "@/components/ui/filter-navigation";
import { cn } from "@/lib/utils";

const selectClass = "h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3.5 text-sm sm:w-auto sm:min-w-[18rem] pointer-fine:h-10";

/** Chooses the email to preview and the width to see it at. Both are kept in the address. */
export function EmailPreviewPicker({ samples, current, width }: { samples: { id: string; label: string }[]; current: string; width: number }) {
  const { apply, value, pending } = useFilterNavigation();
  const id = useId();
  const chosenWidth = Number(value("width")) || width;
  return (
    <div className="relative flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">
          Email
        </label>
        <select id={id} className={selectClass} value={value("email") || current} onChange={(e) => apply({ email: e.target.value })}>
          {samples.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <div role="group" aria-label="Preview width" className="flex h-11 items-center gap-1 rounded-xl bg-muted/60 p-1 text-sm pointer-fine:h-10">
        {[
          { w: 600, label: "Desktop" },
          { w: 375, label: "Phone" },
        ].map((o) => (
          <button
            key={o.w}
            type="button"
            aria-pressed={chosenWidth === o.w}
            onClick={() => apply({ width: o.w === 600 ? null : String(o.w) })}
            className={cn("h-full rounded-lg px-3.5 font-medium text-muted-foreground transition-colors", chosenWidth === o.w && "bg-card text-foreground shadow-sm")}
          >
            {o.label}
          </button>
        ))}
      </div>
      <PendingLine pending={pending} className="absolute inset-x-0 -bottom-3" />
    </div>
  );
}

/** The email itself, in a frame that grows to its full height. No scripts run inside it. */
export function EmailFrame({ html, width, title }: { html: string; width: number; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(900);
  return (
    <div className="overflow-x-auto rounded-xl bg-muted/40 p-4 ring-1 ring-foreground/8 sm:p-6">
      <iframe
        ref={frame}
        title={title}
        srcDoc={html}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        onLoad={() => {
          const doc = frame.current?.contentDocument;
          if (doc) setHeight(Math.max(400, doc.documentElement.scrollHeight));
        }}
        style={{ width, height }}
        className="mx-auto block max-w-none border-0 bg-white"
      />
    </div>
  );
}
