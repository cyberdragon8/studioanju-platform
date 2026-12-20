import { Download, X } from "lucide-react";
import Link from "next/link";
import { EmailFrame } from "@/components/mail/email-frame";
import { EmptyState, Panel, Pill } from "@/components/ui/panel";
import { allKinds, classLabels } from "@/lib/email/kinds";
import { getEmailLogEntry, listEmailLog } from "@/lib/email/log";
import { kindName, logHref, relatedLabel, type LogParams } from "@/lib/email/log-view";
import { EMAIL_LOG_RETENTION_MONTHS, isLogStatus, logStatusLabels, logStatusTone, logStatuses, statusLabel, type LogEvent } from "@/lib/email/rules";
import { formatDateTime } from "@/lib/format";
import { hasRemoteImages, sanitizeEmailHtml } from "@/lib/mail/sanitize";

// The Email Log: every email and text the platform tried to send for the studio, with what happened to it.
// Used for the whole studio under Settings, Email, and for one project from its Mail page.

const PAGE = 50;
const field = "h-11 min-w-0 rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const label = "grid gap-1.5 text-sm font-medium";

const tone = (status: string) => (isLogStatus(status) ? logStatusTone[status] : "neutral");

export async function EmailLog({ studioId, basePath, params, fixedProjectId, projects }: { studioId: string; basePath: string; params: LogParams; fixedProjectId?: string; projects?: { id: string; name: string }[] }) {
  const pageNumber = Math.max(1, Math.min(1000, Number.parseInt(params.page ?? "1", 10) || 1));
  const filters = { q: params.q, kind: params.kind, status: params.status, projectId: fixedProjectId ?? params.project, from: params.from, to: params.to, channel: params.channel };
  const [{ rows, total }, open] = await Promise.all([listEmailLog(studioId, filters, { limit: PAGE, offset: (pageNumber - 1) * PAGE }), params.open ? getEmailLogEntry(studioId, params.open, fixedProjectId) : null]);
  const filtered = Boolean(params.q || params.kind || params.status || params.from || params.to || params.channel || (!fixedProjectId && params.project));
  const exportQuery = new URLSearchParams(Object.entries({ ...filters, project: filters.projectId, projectId: undefined }).filter((e): e is [string, string] => Boolean(e[1])));
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const closeHref = logHref(basePath, params, { open: undefined });

  return (
    <>
      <Panel className="rise" title="Find a Message" description={`Every email and text sent for the studio is kept here for ${EMAIL_LOG_RETENTION_MONTHS} months, then deleted.`}>
        <form method="get" action={basePath} role="search" aria-label="Email log filters" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className={`${label} sm:col-span-2`}>
            Recipient or Subject
            <input type="search" name="q" defaultValue={params.q ?? ""} maxLength={100} className={field} />
          </label>
          <label className={label}>
            Kind
            <select name="kind" defaultValue={params.kind ?? ""} className={field}>
              <option value="">Any Kind</option>
              {allKinds.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Status
            <select name="status" defaultValue={params.status ?? ""} className={field}>
              <option value="">Any Status</option>
              {logStatuses.map((s) => (
                <option key={s} value={s}>
                  {s === "skipped" ? "Not Sent, Held Back" : s === "failed" ? "Not Sent, Failed" : logStatusLabels[s]}
                </option>
              ))}
            </select>
          </label>
          {projects && !fixedProjectId ? (
            <label className={label}>
              Project
              <select name="project" defaultValue={params.project ?? ""} className={field}>
                <option value="">Any Project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className={label}>
            From Date
            <input type="date" name="from" defaultValue={params.from ?? ""} className={field} />
          </label>
          <label className={label}>
            To Date
            <input type="date" name="to" defaultValue={params.to ?? ""} className={field} />
          </label>
          <div className="flex flex-wrap items-end gap-3">
            <button type="submit" className="inline-flex h-11 items-center rounded-md bg-primary px-6 text-sm font-medium text-primary-foreground">
              Search
            </button>
            {filtered ? (
              <Link href={basePath} className="inline-flex h-11 items-center text-sm underline underline-offset-4">
                Clear Filters
              </Link>
            ) : null}
          </div>
        </form>
      </Panel>

      <Panel
        className="rise mt-8"
        title={`${total} ${total === 1 ? "Message" : "Messages"}`}
        action={
          <a href={`/api/email-log/export?${exportQuery.toString()}`} className="inline-flex h-10 items-center gap-2 rounded-md bg-card px-5 text-sm font-medium ring-1 ring-foreground/12 hover:ring-foreground/30 pointer-coarse:h-11">
            <Download aria-hidden className="size-4" strokeWidth={1.7} />
            Download CSV
          </a>
        }
        flush
      >
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-left text-sm">
              <caption className="sr-only">Messages sent, newest first</caption>
              <thead className="text-[0.8125rem] text-muted-foreground">
                <tr>
                  <th className="py-3 pl-6 pr-3 font-semibold sm:pl-8">Sent</th>
                  <th className="px-3 py-3 font-semibold">To</th>
                  <th className="px-3 py-3 font-semibold">Subject</th>
                  <th className="px-3 py-3 font-semibold">Kind</th>
                  <th className="py-3 pl-3 pr-6 font-semibold sm:pr-8">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="whitespace-nowrap py-3.5 pl-6 pr-3 text-muted-foreground sm:pl-8">{formatDateTime(r.createdAt)}</td>
                    <td className="max-w-[16rem] px-3 py-3.5">
                      <span className="block truncate">{r.toAddresses[0] ?? r.toAddress}</span>
                      {r.toAddresses.length > 1 || r.ccCount ? <span className="block text-xs text-muted-foreground">{[r.toAddresses.length > 1 ? `and ${r.toAddresses.length - 1} more` : "", r.ccCount ? `${r.ccCount} copied` : ""].filter(Boolean).join(", ")}</span> : null}
                    </td>
                    <td className="max-w-[20rem] px-3 py-3.5">
                      <Link href={logHref(basePath, params, { open: r.id })} scroll={false} className="block truncate font-medium underline-offset-4 hover:underline" aria-label={`Details for ${r.subject}`}>
                        {r.subject}
                      </Link>
                      {r.projectName && !fixedProjectId ? <span className="block truncate text-xs text-muted-foreground">{r.projectName}</span> : null}
                    </td>
                    <td className="px-3 py-3.5">
                      <span className="block">{kindName(r.kind)}</span>
                      <span className="block text-xs text-muted-foreground">{r.channel === "sms" ? "Text" : "Email"}, {r.messageClass === "optional" ? classLabels.optional : classLabels.service}</span>
                    </td>
                    <td className="py-3.5 pl-3 pr-6 sm:pr-8">
                      <Pill tone={tone(r.status)}>{statusLabel(r.status, r.skipReason)}</Pill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6 sm:p-8">
            <EmptyState title={filtered ? "Nothing Matches Those Filters" : "Nothing Has Been Sent Yet"}>{filtered ? "Try a wider date range or fewer filters." : "Emails and texts appear here as soon as the platform sends them."}</EmptyState>
          </div>
        )}
        {pages > 1 ? (
          <nav aria-label="Email log pages" className="flex items-center justify-between gap-4 border-t border-border/70 px-6 py-4 text-sm sm:px-8">
            {pageNumber > 1 ? (
              <Link href={logHref(basePath, params, { page: String(pageNumber - 1), open: undefined })} className="underline underline-offset-4">
                Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted-foreground">
              Page {pageNumber} of {pages}
            </span>
            {pageNumber < pages ? (
              <Link href={logHref(basePath, params, { page: String(pageNumber + 1), open: undefined })} className="underline underline-offset-4">
                Older
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </Panel>

      {open ? (
        <>
          <Link href={closeHref} scroll={false} aria-label="Close Details" className="fixed inset-0 z-40 bg-foreground/25" />
          <aside role="dialog" aria-label="Message details" className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl overflow-y-auto bg-card p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="eyebrow mb-2">{kindName(open.kind)}</p>
                <h2 className="text-lg leading-tight">{open.subject}</h2>
              </div>
              <Link href={closeHref} scroll={false} className="inline-flex size-11 shrink-0 items-center justify-center rounded-md ring-1 ring-foreground/12 hover:ring-foreground/30" aria-label="Close">
                <X aria-hidden className="size-4" />
              </Link>
            </div>
            <p className="mt-4">
              <Pill tone={tone(open.status)}>{statusLabel(open.status, open.skipReason)}</Pill>
            </p>
            {open.error ? <p className="mt-3 text-sm text-destructive">{open.error}</p> : null}

            <dl className="mt-6 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
              <dt className="text-muted-foreground">To</dt>
              <dd className="break-words">{open.toAddresses.length ? open.toAddresses.join(", ") : open.toAddress}</dd>
              {open.ccCount ? (
                <>
                  <dt className="text-muted-foreground">Copied To</dt>
                  <dd>{open.ccCount === 1 ? "1 other address" : `${open.ccCount} other addresses`}</dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">Type</dt>
              <dd>
                {open.channel === "sms" ? "Text message" : "Email"}, {open.messageClass === "optional" ? "optional, with an unsubscribe link" : "service, needed to use the platform"}
              </dd>
              {open.projectName && open.projectId ? (
                <>
                  <dt className="text-muted-foreground">Project</dt>
                  <dd>
                    <Link href={`/projects/${open.projectId}`} className="underline underline-offset-4">
                      {open.projectName}
                    </Link>
                  </dd>
                </>
              ) : null}
              {relatedLabel(open.relatedType) ? (
                <>
                  <dt className="text-muted-foreground">About</dt>
                  <dd>{relatedLabel(open.relatedType)}</dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">Sent By</dt>
              <dd>{open.triggeredByName ?? "Sent automatically"}</dd>
              {open.providerId ? (
                <>
                  <dt className="text-muted-foreground">Provider Reference</dt>
                  <dd className="break-all">{open.providerId}</dd>
                </>
              ) : null}
            </dl>

            <h3 className="mt-8 text-base">Timeline</h3>
            <ol className="mt-3 grid gap-2 text-sm" aria-label="Status timeline">
              {(open.events as LogEvent[]).map((e, i) => (
                <li key={`${e.status}-${e.at}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 rounded-xl bg-muted/50 px-4 py-2.5">
                  <span className="font-medium">{e.status === "skipped" ? statusLabel("skipped", e.detail) : statusLabel(e.status)}</span>
                  <span className="text-muted-foreground">{formatDateTime(new Date(e.at))}</span>
                  {e.detail && e.status !== "skipped" ? <span className="w-full text-muted-foreground">{e.detail}</span> : null}
                </li>
              ))}
            </ol>

            <h3 className="mt-8 text-base">The Message</h3>
            <p className="mt-1 text-sm text-muted-foreground">Sign in codes and private links, such as a signing link, are never kept.</p>
            <div className="mt-3">
              {open.bodyHtml ? (
                <EmailFrame html={sanitizeEmailHtml(open.bodyHtml)} remoteImages={hasRemoteImages(open.bodyHtml)} title="The message as sent" />
              ) : (
                <pre className="whitespace-pre-wrap break-words rounded-xl bg-muted/50 p-4 font-sans text-sm leading-relaxed">{open.bodyText ?? "No copy of this message was kept."}</pre>
              )}
            </div>
          </aside>
        </>
      ) : null}
    </>
  );
}
