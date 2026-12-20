"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import { startProjectFromLead } from "@/app/(app)/leads/actions";
import { FormError, genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/pricing/money";
import { cn } from "@/lib/utils";

export type SignedLeadOption = { id: string; clientName: string; siteAddress: string | null; typeLabel: string | null; rooms: number; feeCents: number | null; contact: string; hasEmail: boolean; signed: string };

// Choose a signed lead and turn it into a client and a project in one step.
export function SignedLeadPicker({ leads }: { leads: SignedLeadOption[] }) {
  const router = useRouter();
  const name = useId();
  const [chosen, setChosen] = useState(leads.length === 1 ? leads[0].id : "");
  const [invite, setInvite] = useState(true);
  const [deposit, setDeposit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lead = leads.find((l) => l.id === chosen) ?? null;

  const start = async () => {
    if (!lead) return setError("Choose a signed lead first.");
    setBusy(true);
    setError(null);
    const result = await startProjectFromLead(lead.id, { invitePortal: invite && lead.hasEmail, depositInvoice: deposit && Boolean(lead.feeCents) }).catch(() => null);
    setBusy(false);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError("formError" in result ? result.formError : genericFailure);
    toast.success("Project started");
    router.push(`/projects/${result.projectId}`);
  };

  return (
    <div className="grid gap-5">
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-medium">Signed Leads Waiting</legend>
        {leads.map((l) => (
          <label key={l.id} className={cn("flex cursor-pointer items-start gap-4 rounded-xl bg-background/60 p-4 ring-1 transition-colors", chosen === l.id ? "ring-2 ring-foreground" : "ring-foreground/[0.08] hover:ring-foreground/25")}>
            <input type="radio" name={name} value={l.id} checked={chosen === l.id} onChange={() => setChosen(l.id)} className="mt-1 size-4 accent-[var(--foreground)]" />
            <span className="min-w-0 flex-1">
              <span className="block font-heading text-[1.25rem] leading-tight">{l.clientName}</span>
              <span className="mt-0.5 block text-sm text-muted-foreground">{[l.siteAddress, l.typeLabel, l.rooms ? `${l.rooms} ${l.rooms === 1 ? "room" : "rooms"}` : null].filter(Boolean).join(", ") || "No details yet"}</span>
            </span>
            <span className="shrink-0 text-right text-sm text-muted-foreground">
              {l.feeCents ? <span className="block text-foreground">{formatMoney(l.feeCents)} + GST</span> : null}
              Signed {l.signed}
            </span>
          </label>
        ))}
      </fieldset>
      {lead ? (
        <div className="grid gap-2 text-sm">
          <label className="flex min-h-11 items-start gap-3">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--foreground)]" checked={invite && lead.hasEmail} disabled={!lead.hasEmail} onChange={(e) => setInvite(e.target.checked)} />
            <span>{lead.hasEmail ? `Invite ${lead.contact} to the client portal` : "No email on the lead, so no portal invite"}</span>
          </label>
          <label className="flex min-h-11 items-start gap-3">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--foreground)]" checked={deposit && Boolean(lead.feeCents)} disabled={!lead.feeCents} onChange={(e) => setDeposit(e.target.checked)} />
            <span>{lead.feeCents ? "Create the design fee deposit invoice as a draft" : "No proposal with a fee, so no deposit invoice"}</span>
          </label>
        </div>
      ) : null}
      <FormError message={error} />
      <div>
        <Button type="button" size="lg" disabled={busy || !lead} onClick={start}>
          {busy ? "Starting" : "Start the Project"}
        </Button>
      </div>
    </div>
  );
}
