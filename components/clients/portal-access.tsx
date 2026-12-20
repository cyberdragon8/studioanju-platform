"use client";

import { Check, Clock, KeyRound } from "lucide-react";
import Link from "next/link";
import { smallButton } from "./detail-card";

// Client access to the portal. Each project's Portal page is the one place to give, resend and remove access; the
// client page lists who can see what, read only, with a link to each project's Portal.

export type PortalPerson = { userId: string; name: string; email: string; projects: { id: string; name: string }[]; status: string; signedIn: boolean };

/** The client page's read only list: who can sign in, whether they have, which projects each can see, and a button
 * to manage access on each project's Portal page. */
export function PortalAccessList({ people, projects }: { people: PortalPerson[]; projects: { id: string; name: string }[] }) {
  if (!projects.length) return <p className="text-muted-foreground">Start a project first to give portal access.</p>;
  return (
    <div className="flex flex-1 flex-col gap-3">
      {people.length ? (
        <ul aria-label="People with portal access" className="grid grid-cols-1 divide-y divide-border/60">
          {people.map((person) => (
            <li key={person.userId} className="grid min-w-0 gap-0.5 py-2 first:pt-0">
              <span className="flex min-w-0 items-center justify-between gap-3">
                <span className="min-w-0 truncate font-medium" title={person.email}>
                  {person.name}
                </span>
                {person.signedIn ? (
                  <span className="flex shrink-0 items-center gap-1 text-[13px] text-[var(--success)]">
                    <Check aria-hidden className="size-3.5" strokeWidth={2} />
                    Signed In
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1 text-[13px] text-clay">
                    <Clock aria-hidden className="size-3.5" strokeWidth={1.8} />
                    Invited
                  </span>
                )}
              </span>
              <span className="truncate text-[13px] text-muted-foreground" title={`${person.status}. Can see ${person.projects.map((p) => p.name).join(", ")}`}>
                {person.status}
                {projects.length > 1 ? `. Can see ${person.projects.map((p) => p.name).join(", ")}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-1.5 text-muted-foreground">
          <KeyRound aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
          No portal access yet
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
        {projects.length === 1 ? (
          <Link href={`/projects/${projects[0].id}/portal`} className={smallButton()}>
            Manage on the Portal
          </Link>
        ) : (
          <>
            <span className="text-[13px] text-muted-foreground">Manage on the Portal</span>
            {projects.map((p) => (
              <Link key={p.id} href={`/projects/${p.id}/portal`} aria-label={`Manage on the Portal for ${p.name}`} className={smallButton("max-w-full")}>
                <span className="truncate">{p.name}</span>
              </Link>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
