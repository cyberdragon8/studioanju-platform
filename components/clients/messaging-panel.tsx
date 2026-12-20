import { BellOff, Check, CircleAlert, type LucideIcon } from "lucide-react";
import { MessagingButton } from "@/components/clients/messaging-button";
import { clientAddresses } from "@/lib/email/contact-view";
import { consentLabels, getKind } from "@/lib/email/kinds";
import { methodLabels, type PreferenceMethod } from "@/lib/email/preferences";
import { formatTimestamp } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DetailCard } from "./detail-card";

/**
 * What the studio may send each of a client's addresses: where consent came from, what the person has turned
 * off, and whether the address has bounced or been marked as spam. Also where a request to stop is recorded.
 * Each address is one compact row: its state as coloured text, when that last changed, and one line on why. The
 * full wording sits in the line's tooltip.
 */
export async function MessagingPanel({ studioId, clientId }: { studioId: string; clientId: string }) {
  const addresses = await clientAddresses(studioId, clientId);
  return (
    <DetailCard id="messages" title="Messages and Consent" intro="Service messages always go. Optional ones stop when asked.">
      {addresses.length ? (
        <ul aria-label="Addresses and mobiles" className="grid grid-cols-1 divide-y divide-border/60">
          {addresses.map((a) => {
            const m = a.messaging;
            const everything = m.choices.find((c) => c.channel === a.channel && c.kind === "*");
            const stopped = everything ? !everything.subscribed : false;
            const off = m.choices.filter((c) => c.channel === a.channel && c.kind !== "*" && !c.subscribed);
            const consent = m.consent ? { ...consentLabels[m.consent.source], at: m.consent.recordedAt, recorded: m.consent.detail } : { ...consentLabels.added_by_studio, at: a.addedAt, recorded: null };
            const how = (method: string) => methodLabels[method as PreferenceMethod] ?? method;
            const offLines = off.map((c) => `Unsubscribed from ${getKind(c.kind)?.name ?? c.kind}, ${formatTimestamp(c.changedAt)}, ${how(c.method)}.`);

            let state: { label: string; icon: LucideIcon; warn: boolean; at: Date; line: string; full: string[] };
            if (m.flag) {
              state = {
                label: m.flag.status === "complained" ? "Marked as Spam" : "Email Bounced",
                icon: CircleAlert,
                warn: true,
                at: m.flag.at,
                line: "No optional email is sent until the flag is cleared.",
                full: ["No optional email is sent to this address until the flag is cleared.", m.flag.detail ?? ""],
              };
            } else if (stopped && everything) {
              state = {
                label: a.channel === "sms" ? "Optional Texts Stopped" : "Optional Emails Stopped",
                icon: BellOff,
                warn: true,
                at: everything.changedAt,
                line: `Stopped ${how(everything.method)}.`,
                full: [`Stopped ${formatTimestamp(everything.changedAt)}, ${how(everything.method)}.`],
              };
            } else if (a.channel === "email") {
              state = {
                label: "Optional Emails Allowed",
                icon: Check,
                warn: false,
                at: consent.at,
                line: off.length ? `${consent.name}. Unsubscribed from ${off.length === 1 ? "one kind" : `${off.length} kinds`}.` : `${consent.name}.`,
                full: [`Consent: ${consent.name}, ${formatTimestamp(consent.at)}. ${consent.detail}`, m.consent?.source === "enquiry_contact" || m.consent?.source === "enquiry_form" ? (consent.recorded ?? "") : ""],
              };
            } else {
              state = {
                label: "Texts Allowed",
                icon: Check,
                warn: false,
                at: a.addedAt,
                line: "Texts go only with an email, about their own project.",
                full: ["Texts are sent only with an email, about this person's own project."],
              };
            }
            const tooltip = [...state.full, ...offLines].filter(Boolean).join(" ");

            return (
              <li key={`${a.channel}:${a.address}`} className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0">
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="min-w-0 truncate font-medium" title={a.address}>
                      {a.address}
                    </span>
                    <span className="shrink-0 text-[13px] text-muted-foreground">{a.who}</span>
                  </span>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-[13px]">
                    <span className={cn("inline-flex items-center gap-1 font-medium", state.warn ? "text-clay" : "text-[var(--success)]")}>
                      <state.icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
                      {state.label}
                    </span>
                    <span className="text-muted-foreground">{formatTimestamp(state.at)}</span>
                  </span>
                  <span className="truncate text-[13px] text-muted-foreground" title={tooltip}>
                    {state.line}
                  </span>
                </span>
                {stopped ? (
                  everything?.method === "studio" ? (
                    <MessagingButton clientId={clientId} channel={a.channel} address={a.address} allow label={a.channel === "sms" ? "Allow Texts Again" : "Allow Optional Emails Again"} done="Optional messages allowed again" />
                  ) : null
                ) : (
                  <MessagingButton clientId={clientId} channel={a.channel} address={a.address} allow={false} label={a.channel === "sms" ? "Stop Texts to This Number" : "Stop Optional Emails"} done={a.channel === "sms" ? "Optional texts stopped" : "Optional emails stopped"} />
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">Add an email or a mobile to see what can be sent.</p>
      )}
    </DetailCard>
  );
}
