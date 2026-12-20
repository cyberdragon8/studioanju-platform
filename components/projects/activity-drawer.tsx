"use client";

import { ArrowRight, History } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { Drawer } from "@/components/selection/drawer";
import { cn } from "@/lib/utils";

/**
 * The Activity button at the top of a project's Overview. It shows how many things happened today and opens the
 * latest activity in a panel from the right, grouped by day, with Show All for the full Activity page.
 */
export function ActivityDrawer({ today, href, children, className }: { today: number; href: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" data-guide="project.activity" className={cn(smallAction, className)}>
        <History aria-hidden />
        Activity
        {today ? (
          <span className="-mr-1 rounded-full bg-muted px-1.5 text-[11.5px] font-semibold leading-5 text-foreground">
            {today}
            <span className="sr-only"> today</span>
          </span>
        ) : null}
      </button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title="Activity"
        description={today ? `${today} ${today === 1 ? "change" : "changes"} today. The latest are below.` : "The latest changes on this project."}
        footer={
          <div className="flex justify-end">
            <Link href={href} onClick={() => setOpen(false)} className={smallPrimary}>
              Show All
              <ArrowRight aria-hidden />
            </Link>
          </div>
        }
      >
        {children}
      </Drawer>
    </>
  );
}
