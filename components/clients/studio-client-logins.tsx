"use client";

import { Users } from "lucide-react";
import { useId } from "react";
import { PendingLine, useFilterNavigation } from "@/components/ui/filter-navigation";
import type { ClientLoginView } from "@/lib/portal/logins";
import { ClientLoginRow } from "./client-logins";

// Settings, Team, Clients: every client who can sign in to the portal, across all projects, with a filter by
// project. Each row opens to show sign ins, passkeys and a link to each project's Portal page.

export function StudioClientLogins({ people, projects, project, canAdmin }: { people: ClientLoginView[]; projects: { id: string; name: string }[]; project: string | null; canAdmin: boolean }) {
  const { apply, value, pending } = useFilterNavigation();
  const id = useId();
  const chosen = value("project") || project || "";
  const shown = chosen ? people.filter((p) => p.projects.some((x) => x.id === chosen)) : people;
  return (
    <div>
      <div className="relative flex flex-wrap items-center gap-3 border-b border-border/70 px-5 py-3 sm:px-6">
        <label htmlFor={id} className="text-sm text-muted-foreground">
          Project
        </label>
        <select id={id} value={chosen} onChange={(e) => apply({ project: e.target.value || null })} className="h-10 min-w-0 rounded-lg border border-input bg-card px-3 text-sm pointer-coarse:h-11 sm:min-w-[16rem]">
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <span className="text-sm text-muted-foreground">
          {shown.length} {shown.length === 1 ? "client" : "clients"}
        </span>
        <PendingLine pending={pending} className="absolute inset-x-0 -bottom-px" />
      </div>
      {shown.length ? (
        <ul aria-label="Client sign ins" className="divide-y divide-border/70">
          {shown.map((p) => (
            <ClientLoginRow key={p.userId} person={p} mode="studio" canAdmin={canAdmin} />
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 px-5 py-5 text-sm text-muted-foreground sm:px-6">
          <Users aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
          {chosen ? "Nobody can sign in to this project yet. Give access on its Portal page." : "No clients yet. Give a client access on a project's Portal page."}
        </p>
      )}
    </div>
  );
}
