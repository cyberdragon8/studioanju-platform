"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { saveSummaryRecipients } from "./actions";

type Person = { id: string; name: string; email: string; admin: boolean };

const same = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** A tick for each person on the team. Saving an unchanged default keeps it as Every Studio Admin. */
export function SummaryRecipientsForm({ people, chosen }: { people: Person[]; chosen: string[] | null }) {
  const admins = people.filter((p) => p.admin).map((p) => p.id);
  const [saved, setSaved] = useState<string[] | null>(chosen);
  const [ticked, setTicked] = useState<string[]>(chosen ?? admins);
  const [pending, startTransition] = useTransition();
  const current = saved ?? admins;
  const changed = !same(ticked, current);

  const save = (userIds: string[] | null) =>
    startTransition(async () => {
      const result = await saveSummaryRecipients({ userIds }).catch(() => null);
      if (!result) return void toast.error(genericFailure);
      if (!result.ok) return void toast.error(result.formError);
      setSaved(result.userIds);
      setTicked(result.userIds ?? admins);
      toast.success(result.userIds ? "Saved. The next summary goes to the people ticked." : "Saved. Every studio admin gets the summary.");
    });

  return (
    <div className="flex flex-col gap-4">
      <fieldset>
        <legend className="sr-only">Who gets the supplier update summary</legend>
        <ul className="-mx-5 divide-y divide-border/70 border-y border-border/70 sm:-mx-6">
          {people.map((p) => {
            const on = ticked.includes(p.id);
            return (
              <li key={p.id}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 px-5 py-2.5 sm:px-6">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => setTicked((list) => (on ? list.filter((id) => id !== p.id) : [...list, p.id]))}
                    className="size-4 shrink-0 accent-foreground"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{p.name}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{p.email}</span>
                  </span>
                  <span className="shrink-0 text-[13px] text-muted-foreground">{p.admin ? "Studio Admin" : "Designer"}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground">{saved ? `${ticked.length.toLocaleString("en-AU")} ticked.` : "Nobody chosen yet, so every studio admin gets it."}</p>
        <div className="flex flex-wrap items-center gap-2">
          {saved ? (
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => save(null)}>
              Every Studio Admin
            </Button>
          ) : null}
          <Button type="button" size="sm" disabled={pending || !changed || !ticked.length} onClick={() => save(ticked)}>
            {pending ? "Saving" : "Save"}
          </Button>
        </div>
      </div>
    </div>
  );
}
