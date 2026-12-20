import { AtSign, Camera, FileText, HandCoins, ListChecks, Mail, MailPlus, MessageSquare, PenLine, Receipt, RefreshCw, Ruler, Sparkles, SwatchBook, Tag, ThumbsUp, Truck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Pill } from "@/components/ui/panel";
import type { InboxItem, InboxKind } from "@/lib/inbox/group";
import { accentSoft, type Accent } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";

export const inboxIcons: Record<InboxKind, LucideIcon> = {
  enquiry: MailPlus,
  message: Mail,
  mail: AtSign,
  comment: MessageSquare,
  decision: ThumbsUp,
  signature: PenLine,
  supplier: Truck,
  supplier_update: RefreshCw,
  render: Camera,
  scheme: Sparkles,
  plan: Ruler,
  document: FileText,
  invoice: Receipt,
  bill: HandCoins,
  price_alert: Tag,
  sample: SwatchBook,
  task: ListChecks,
};

/** Each kind keeps one colour, so the feed can be scanned by colour as well as by icon. */
export const inboxAccents: Record<InboxKind, Accent> = {
  enquiry: "sage",
  message: "slate",
  mail: "sage",
  comment: "plum",
  decision: "olive",
  signature: "plum",
  supplier: "clay",
  supplier_update: "sage",
  render: "ochre",
  scheme: "sage",
  plan: "slate",
  document: "slate",
  invoice: "olive",
  bill: "clay",
  price_alert: "ochre",
  sample: "sage",
  task: "plum",
};

/** What kind of thing an item is, read out before its title. */
export const inboxKindLabels: Record<InboxKind, string> = {
  enquiry: "Enquiry",
  message: "Message",
  mail: "Email",
  comment: "Comment",
  decision: "Decision",
  signature: "Signature",
  supplier: "Supplier",
  supplier_update: "Supplier Update",
  render: "Render",
  scheme: "Scheme",
  plan: "Floor Plan",
  document: "Document",
  invoice: "Invoice",
  bill: "Bill",
  price_alert: "Price or Stock Alert",
  sample: "Sample",
  task: "Task",
};

/**
 * One inbox item as a link straight to where it is dealt with: an icon for its kind, the title, one line of
 * detail, then the project and when. Used on the inbox page, the dashboard and in the bell's panel.
 */
export function InboxItemLink({ item, when, unread, compact, onNavigate }: { item: InboxItem; when: string; unread: boolean; compact?: boolean; onNavigate?: () => void }) {
  const Icon = inboxIcons[item.kind];
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={cn(
        "group flex min-w-0 items-start gap-3.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none",
        compact ? "rounded-md px-2.5 py-2.5" : "px-6 py-4 sm:px-8",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex shrink-0 items-center justify-center rounded-full",
          compact ? "size-8" : "size-10",
          item.problem ? "bg-destructive/10 text-destructive" : accentSoft[inboxAccents[item.kind]],
        )}
      >
        <Icon className={compact ? "size-4" : "size-[18px]"} strokeWidth={1.7} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="sr-only">{inboxKindLabels[item.kind]}: </span>
          <span className={cn("font-medium leading-snug text-foreground", compact ? "text-[14px]" : "text-[15px]")}>{item.title}</span>
          {unread ? <Pill tone="brand">New</Pill> : null}
        </span>
        <span className={cn("mt-0.5 block text-muted-foreground", compact ? "line-clamp-2 text-[13px] leading-snug" : "truncate text-[14px]")}>{item.detail}</span>
        <span className={cn("mt-1 block text-muted-foreground/80", compact ? "text-xs" : "text-[13px]")}>
          {item.projectName}, {when}
        </span>
      </span>
    </Link>
  );
}

/**
 * The same item as one tight line, for the dashboard: icon, title and detail on the left, project and time on
 * the right. Repeats of the same thing are folded into one line with a count.
 */
export function InboxItemRow({ item, when, unread, count = 1, compact }: { item: InboxItem; when: string; unread: boolean; count?: number; compact?: boolean }) {
  const Icon = inboxIcons[item.kind];
  if (compact) {
    return (
      <Link href={item.href} className="group flex min-w-0 items-center gap-3 px-5 py-2.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none sm:px-6 pointer-coarse:min-h-14">
        <span aria-hidden className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", item.problem ? "bg-destructive/10 text-destructive" : accentSoft[inboxAccents[item.kind]])}>
          <Icon className="size-4" strokeWidth={1.7} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="sr-only">{inboxKindLabels[item.kind]}: </span>
            <span className="truncate text-[14px] font-medium">
              {item.title}
              {count > 1 ? <span className="font-normal text-muted-foreground"> ({count})</span> : null}
            </span>
            {unread ? <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-clay">New</span> : null}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {item.projectName}, {when}
          </span>
        </span>
      </Link>
    );
  }
  return (
    <Link
      href={item.href}
      className="group grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 px-5 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-6 pointer-coarse:min-h-14"
    >
      <span aria-hidden className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", item.problem ? "bg-destructive/10 text-destructive" : accentSoft[inboxAccents[item.kind]])}>
        <Icon className="size-4" strokeWidth={1.7} />
      </span>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="sr-only">{inboxKindLabels[item.kind]}: </span>
        {unread ? <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-brand">New</span> : null}
        <span className="truncate text-[14px] font-medium text-foreground">
          {item.title}
          {count > 1 ? <span className="font-normal text-muted-foreground"> ({count})</span> : null}
        </span>
        <span className="hidden min-w-0 truncate text-[13px] text-muted-foreground md:inline">{item.detail}</span>
      </span>
      <span className="col-start-2 truncate text-xs text-muted-foreground sm:col-start-auto sm:max-w-[16rem] sm:text-right">
        {item.projectName}, {when}
      </span>
    </Link>
  );
}
