"use client";

import { useState } from "react";
import { titleCase } from "@/lib/inspiration/display";

/** Words such as styles or materials as quiet chips in Title Case. Long lists show the first few with Show All. */
export function TagChips({ label, tags, max = 8 }: { label: string; tags: string[]; max?: number }) {
  const [all, setAll] = useState(false);
  if (!tags.length) return <p className="text-sm text-muted-foreground">Not identified</p>;
  const shown = all ? tags : tags.slice(0, max);
  return (
    <div className="flex flex-wrap items-center gap-1">
      <ul aria-label={label} className="contents">
        {shown.map((t) => (
          <li key={t} className="inline-flex min-h-6 items-center rounded-md bg-muted/70 px-2 py-0.5 text-[12.5px] leading-tight text-foreground/90 ring-1 ring-inset ring-foreground/[0.08]">
            {titleCase(t)}
          </li>
        ))}
      </ul>
      {tags.length > max ? (
        <button type="button" onClick={() => setAll(!all)} className="min-h-6 cursor-pointer px-1 text-[12.5px] font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
          {all ? "Show Fewer" : `Show All ${tags.length}`}
        </button>
      ) : null}
    </div>
  );
}
