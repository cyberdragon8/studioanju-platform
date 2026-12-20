import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WebsiteEnquiries } from "@/components/leads/website-enquiries";
import { ProposalWorkspace, type FromEmail } from "@/components/proposals/proposal-workspace";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { routeHelp } from "@/content/help/registry";
import { requirePermission } from "@/lib/auth/session";
import { getFinanceSettings } from "@/lib/finance/queries";
import { emailForLead, leadMadeFromThread } from "@/lib/leads/email-intake";
import { websiteEnquiriesWaiting } from "@/lib/leads/queries";
import { isWorkspaceStep, proposalReadiness } from "@/lib/leads/workspace";
import { getProposalSettings } from "@/lib/proposals/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "New Lead" };

// The New Lead and Proposal workspace for someone new: their details, the project, the proposal and sending it,
// with the agreement shown as the client will read it. Website enquiries still waiting for a proposal are listed
// on top, so nobody types one in again. ?email= makes the lead from a received email, read on the server.
export default async function NewLeadPage({ searchParams }: { searchParams: Promise<{ step?: string; email?: string }> }) {
  const [ctx, query] = await Promise.all([requirePermission("projects.manage"), searchParams]);
  const email = query.email ? await emailForLead(ctx.studio.id, query.email) : null;
  if (email) {
    const made = await leadMadeFromThread(ctx.studio.id, email.threadId);
    if (made) redirect(`/leads/${made.id}`);
  }
  const [settings, finance, waiting] = await Promise.all([getProposalSettings(ctx.studio.id), getFinanceSettings(ctx.studio.id), email ? null : websiteEnquiriesWaiting(ctx.studio.id)]);
  const fromEmail: FromEmail | null = email
    ? { id: email.messageId, threadId: email.threadId, subject: email.subject, sender: email.fromName?.trim() ? `${email.fromName.trim()} <${email.fromAddress}>` : email.fromAddress, receivedAt: email.sentAt.toISOString() }
    : null;
  return (
    <>
      <Breadcrumbs items={[{ label: "Leads", href: "/leads" }, { label: "New Lead" }]} />
      {waiting && waiting.count > 0 ? <WebsiteEnquiries count={waiting.count} items={waiting.items} /> : null}
      <ProposalWorkspace
        title="New Lead"
        helpHref={`/help/${routeHelp["/leads/new"]}`}
        lead={null}
        agreement={null}
        settings={settings}
        finance={{
          gstRegistered: finance.gstRegistered,
          depositBps: finance.depositPercentBps,
        }}
        readiness={proposalReadiness(settings)}
        initialStep={isWorkspaceStep(query.step) ? query.step : "client"}
        fromEmail={fromEmail}
      />
    </>
  );
}
