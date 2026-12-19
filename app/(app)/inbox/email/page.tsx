import type { Metadata } from "next";
import Link from "next/link";
import { InboxTabs } from "@/components/inbox/inbox-tabs";
import { MailWorkspace, type MailParams } from "@/components/mail/mail-workspace";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { EMAIL_BASE } from "@/lib/inbox/redirects";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Email" };

// Project email, as the Email tab of the Inbox. It works exactly as Mail did. Old /mail addresses are sent here by proxy.ts.
export default async function InboxEmailPage({ searchParams }: { searchParams: Promise<MailParams> }) {
  const ctx = await requirePermission("projects.manage");
  const params = await searchParams;
  return (
    <>
      <PageHeader title="Inbox" intro="Every email with clients, suppliers and trades, filed by project and kept out of your own inbox." route={EMAIL_BASE}>
        <Link href={`${EMAIL_BASE}/contacts`} className="inline-flex h-11 items-center rounded-md px-4 ring-1 ring-foreground/10 transition-colors hover:bg-card pointer-fine:h-10">
          Trade Contacts
        </Link>
        <Link href="/settings/email" className="inline-flex h-11 items-center rounded-md px-4 ring-1 ring-foreground/10 transition-colors hover:bg-card pointer-fine:h-10">
          Email Settings
        </Link>
      </PageHeader>
      <InboxTabs active="email" />
      <MailWorkspace ctx={ctx} basePath={EMAIL_BASE} params={params} />
    </>
  );
}
