# Dashboard and Inbox

The dashboard is the first screen after sign in. For the studio it shows what needs attention, a few headline figures, the projects in progress and a setup checklist. For a client it shows their project home instead. The inbox is the studio's full list of things waiting on someone, built live from records that already exist.

## What It Does

- Greets the person and shows their studio and role.
- Shows a Needs You tile with the top four inbox items, folded where the same thing repeats.
- Shows four figures: projects in progress, rooms with a chosen scheme, presentations shared, and renders finished in the last seven days.
- Shows up to six projects in progress with a cover picture.
- Shows a setup checklist to people who can manage branding, until every step is done.
- Gives the studio an Inbox page with filters by kind and by project, grouped into Today, This Week and Earlier.
- Shows a bell in the menu with a count of new items and a short list.

## User Flow

```mermaid
flowchart TD
  A[Sign in] --> B{Role}
  B -->|Client| C[Client home]
  B -->|Studio admin or designer| D[Dashboard]
  D --> E[Needs You tile]
  D --> F[Projects in progress]
  D --> G[Setup checklist]
  E --> H[Inbox page]
  I[Bell in the menu] --> H
  H --> J[Filter by kind or project]
  J --> K[Open the item on its own page]
  H --> L[Mark All as Seen]
```

## Screens and Routes

| Route | Screen | Who |
|---|---|---|
| `/dashboard` | Studio dashboard | Studio admin, designer |
| `/dashboard` | Client home, the same component as `/portal` | Client |
| `/inbox` | Inbox, Needs You tab: replies, drafts to approve, client decisions, enquiries, supplier answers, overdue tasks and At Risk deliveries, urgent first. An old `?type=` or `?project=` address redirects to Activity | Studio admin, designer |
| `/inbox/activity` | Inbox, Activity tab: the full feed. `?type=` filters by kind, `?project=` by project name | Studio admin, designer |
| `/inbox/email` | Inbox, Email tab: project email, as Mail was. `/mail` and every `/mail/...` address redirect here in `proxy.ts`, keeping the query | Studio admin, designer |
| `/inbox/email/contacts` | Trade Contacts | Studio admin, designer |
| Every signed in page | Inbox bell in the side menu or top bar | Studio admin, designer |

On the app host, `/` redirects to `/dashboard` in `proxy.ts`.

## Code Entry Points

| File | Role |
|---|---|
| `app/(app)/dashboard/page.tsx` | Dashboard, with the client branch |
| `app/(app)/inbox/page.tsx` | Needs You tab |
| `app/(app)/inbox/activity/page.tsx` | Activity tab |
| `app/(app)/inbox/email/page.tsx`, `app/(app)/inbox/email/actions.ts` | Email tab and its actions (formerly under `app/(app)/mail`) |
| `lib/inbox/needs-you.ts` | `buildNeedsYou`: which items wait on someone, urgent first then newest |
| `lib/inbox/redirects.ts` | `inboxPathForMail`, the tabs |
| `components/inbox/inbox-tabs.tsx` | The three tabs, with arrow key movement |
| `app/(app)/inbox/actions.ts` | `latestInbox` (for the bell) and `markInboxSeen` |
| `app/(app)/layout.tsx` | Builds the menu and reads the unread count for the bell |
| `lib/inbox/feed.ts` | `inboxFeed`, `hasInbox`, `setInboxSeen` |
| `lib/inbox/group.ts` | Pure parts: item shape, filters, sorting, unread rule, grouping by day, scheme batches, folding repeats |
| `lib/studio/overview.ts` | `studioOverview`: project cards and the four figures |
| `lib/studio/setup.ts` | `setupSteps`: the checklist |
| `components/shell/inbox-bell.tsx` | The bell and its popover |
| `components/inbox/inbox-item.tsx`, `components/inbox/mark-seen-button.tsx` | Row and button |
| `components/portal/client-home.tsx` | What a client sees. Covered in [Client Portal](client-portal.md) |

## Data Touched

| Table | How It Is Used |
|---|---|
| `memberships` | `inbox_seen_at` records when the person last marked the inbox as seen |
| `project_messages`, `presentation_comments`, `presentation_decisions`, `signature_requests` | Client activity that needs a reply or a look |
| `email_messages`, `supplier_request_lines`, `supplier_requests` | Supplier replies and problem lines |
| `renders`, `room_schemes`, `floor_plans`, `documents` | Finished or failed background work |
| `invoices`, `bills` | Overdue invoices and bills waiting for approval |
| `projects`, `clients`, `rooms`, `inspiration_items`, `presentations` | Dashboard cards and figures |
| `studio_branding`, `suppliers`, `products` | Read by the setup checklist |

The inbox has no table of its own. Nothing is written when an item appears or is dealt with.

## Permissions

| Area | Rule |
|---|---|
| Dashboard | Any signed in person. Clients get the client home |
| Needs You, figures, project cards | `projects.manage` |
| Setup checklist | `studio.manage_branding`, so studio admins only |
| Inbox page | `projects.manage` |
| Bell actions | `hasInbox`, which is `projects.manage`. Anyone else gets an empty feed |
| Supplier replies, problem lines, overdue invoices | Also need `projects.view_costs` |
| Bills waiting for approval | Also need `studio.manage_accounting` |

## How It Works

### Building the Feed

`inboxFeed` runs one small, limited query per kind of item, side by side, each filtered on the studio. It then merges the results, sorts newest first and trims to the limit.

| Kind | What Puts It in the Feed | When It Leaves |
|---|---|---|
| Message | A client message with no later studio message in the same thread | When the studio replies, or after 30 days |
| Comment | A client comment on a presentation section with no later studio reply on that section | When the studio replies, or after 30 days |
| Decision | A client approval or request for changes | After 30 days |
| Signature | A document signed or declined | After 30 days |
| Supplier | An inbound supplier email on a request that is not closed | When the request is closed, or after 30 days |
| Supplier | A request line marked back ordered or unavailable | When the request is closed or the line changes |
| Render | A render finished or failed, not counting scheme previews | After 14 days |
| Scheme | A batch of proposed schemes that is finished, with none chosen yet | When one is chosen, or after 14 days |
| Plan | An uploaded plan redrawn and waiting to be checked, or that could not be read | When its status changes, or after 30 days |
| Document | An imported document read and waiting, or that could not be read | When accepted, or after 30 days |
| Invoice | In Xero or part paid, and past its due date | When paid or voided |
| Bill | In Xero and waiting for approval | When approved |

Items that record a failure, a decline or something overdue are flagged as a problem and styled as such.

### New Items

An item is new when it happened after `memberships.inbox_seen_at`. A person who has never marked the inbox as seen sees everything as new. Mark All as Seen sets the column to the database clock. The count is per person, not per studio. The feed asks each source for at least 50 rows so the count stays right even when only a few items are shown.

### Where the Feed Is Used

| Place | Limit | Notes |
|---|---|---|
| Menu bell count | 1 | Read in the app layout on every page. A failure shows zero and never blocks the page |
| Bell popover | 8 | Fetched when the bell is opened |
| Dashboard Needs You | 12 read, 4 shown | Repeats of the same title on the same project are folded into one row with a count |
| Inbox page | 200 | Grouped by day in Brisbane time |

### Dashboard Figures

`studioOverview` reads the six most recently changed projects that are not Complete. Each card's cover is the latest finished render, or failing that the latest inspiration image. The four figures are simple counts scoped to the studio.

### Setup Checklist

`setupSteps` works each step out from saved data, so steps tick themselves off: a logo uploaded, a second team member who is not a client, a supplier, a product, and a project. The section disappears when all five are done.

## Edge Cases and Limits

- Dates are grouped in the `Australia/Brisbane` time zone, which is fixed in the code.
- The project filter on the Inbox page matches on project name, so two projects with the same name are filtered together.
- Marking the inbox as seen does not remove items. They stay until dealt with or until they age out.
- A studio person who is neither admin nor designer would see only the greeting. No such role exists today.
- The feed is computed on every request and is not cached.

## Related

- [Notifications and Inbox](../architecture/notifications-and-inbox.md)
- [Messages](messages.md)
- [Client Portal](client-portal.md)
- [Projects and Rooms](projects-and-rooms.md)
- [Ask AI and Search](ask-ai-and-search.md)
- [Authorisation](../architecture/authorisation.md)
- [Rendering and Caching](../architecture/rendering-and-caching.md)
