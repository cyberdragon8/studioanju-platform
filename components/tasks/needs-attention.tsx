import { BellRing, CircleCheck } from "lucide-react";
import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { getContext, type StudioContext } from "@/lib/auth/session";
import { needsAttention, type AttentionOptions } from "@/lib/tasks/attention";
import { attentionCounts, attentionKinds, attentionLabels, type AttentionItem } from "@/lib/tasks/attention-items";
import { canUseTasks } from "@/lib/tasks/permissions";
import { safeError } from "@/lib/log/safe-error";

/** The list itself, for a page that has already read the items. */
export function NeedsAttentionList({ items, max = 12, className, onTasksPage = false }: { items: AttentionItem[]; max?: number; className?: string; onTasksPage?: boolean }) {
  if (onTasksPage && !items.length) {
    return (
      <p className={`flex items-center gap-2.5 rounded-xl border border-border bg-card px-5 py-3.5 text-sm ${className ?? ""}`}>
        <CircleCheck aria-hidden className="size-[18px] shrink-0 text-sage" strokeWidth={1.8} />
        <span><span className="font-medium">Nothing needs attention.</span> <span className="text-muted-foreground">Nothing is overdue, due today or waiting too long.</span></span>
      </p>
    );
  }
  const counts = attentionCounts(items);
  const shownItems = items.slice(0, max);
  const summary = attentionKinds.filter((k) => counts[k]).map((k) => `${counts[k]} ${attentionLabels[k].toLowerCase()}`);
  return (
    <Panel
      className={className}
      title="Needs Attention"
      description={items.length ? `Today: ${summary.join(", ")}.` : "Nothing is overdue, due today or waiting too long. Checked each time this page opens."}
      action={
        onTasksPage ? undefined : (
          <Link href="/tasks" className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 pointer-fine:min-h-0">
            Open Tasks
          </Link>
        )
      }
      flush={items.length > 0}
    >
      {items.length ? (
        <>
          {attentionKinds.filter((kind) => shownItems.some((i) => i.kind === kind)).map((kind) => (
            <section key={kind} aria-label={attentionLabels[kind]} className="border-b border-border/70 last:border-b-0">
              <h3 className="px-6 pt-4 pb-1 font-sans text-[0.8125rem] font-medium text-muted-foreground sm:px-8">
                {attentionLabels[kind]}, {counts[kind]}
              </h3>
              <ul aria-label={`Needs attention: ${attentionLabels[kind]}`} className="divide-y divide-border/50">
                {shownItems.filter((i) => i.kind === kind).map((item) => (
                  <li key={item.id} className="px-6 py-2.5 sm:px-8">
                    <Link href={item.href} className="inline-flex min-h-11 items-center font-medium break-words underline-offset-4 hover:underline pointer-fine:min-h-0">
                      {item.title}
                    </Link>
                    <span className="block text-sm text-muted-foreground">
                      {item.projectName}. {item.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {items.length > max ? <p className="border-t border-border/70 px-6 py-3 text-sm text-muted-foreground sm:px-8">And {items.length - max} more. Deal with these first.</p> : null}
        </>
      ) : (
        <p className="flex items-center gap-3 text-muted-foreground">
          <BellRing aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />
          You are up to date.
        </p>
      )}
    </Panel>
  );
}

/**
 * The daily Needs Attention list: overdue tasks, tasks due today, client approvals that have waited too long and
 * things waiting on suppliers. A server component that reads its own data, so a page only has to place it:
 *
 *   <NeedsAttention />
 *
 * It works out who is signed in by itself. A page that already has the signed-in context can pass it as ctx.
 * A studio admin sees the whole studio. A designer sees their own tasks and the projects they run. A client, or
 * nobody signed in, gets nothing. A problem reading it never stops the page around it from showing.
 */
export async function NeedsAttention({ ctx, max, className, onTasksPage, ...options }: { ctx?: StudioContext; max?: number; className?: string; onTasksPage?: boolean } & AttentionOptions) {
  const who = ctx ?? (await getContext());
  if (!who || !canUseTasks({ platformRole: who.user.platformRole, role: who.role })) return null;
  const items = await needsAttention(who, options).catch((error) => {
    console.error("Needs Attention failed", safeError(error));
    return null;
  });
  if (!items) return null;
  return <NeedsAttentionList items={items} max={max} className={className} onTasksPage={onTasksPage} />;
}
