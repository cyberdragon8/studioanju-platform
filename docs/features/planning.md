# Planning and Deadlines

Planning joins a project's dates together. A signed agreement or a project with a start and target completion gets phase dates and Installation and Target Completion milestones. Each chosen item gets an order by date counted back from installation. Each purchase order line gets an expected delivery date. Anything that will arrive after installation is At Risk, and a late client approval moves the dates that depend on it, with a record.

## What It Does

- Fills empty phase dates and adds the Installation and Target Completion milestones from the studio's standard project template, fitted between the project's start and target. Idempotent.
- Shows an order by date for every chosen item not yet ordered: installation less the supplier's lead time, or the studio default (8 weeks until changed).
- Sets each line's expected delivery when a purchase order is sent: the order date plus the lead time.
- Flags At Risk goods in Needs Attention, the Inbox's Needs You, the Calendar, Arriving and the project overview.
- Reads a new date or lead time from a supplier's reply and offers to apply it in one click, or lets the designer set one by hand.
- Moves an item's order by date and expected delivery later when the client approves it after its order by date.

## User Flow

```mermaid
flowchart LR
  A["Agreement signed or project dated"] --> B["Phases and milestones"]
  B --> C["Item chosen: order by date"]
  C --> D["Order sent: expected delivery"]
  D --> E{"After installation?"}
  E -- Yes --> F["At Risk everywhere"]
  E -- No --> G["On Track"]
  H["Supplier reply or late approval"] --> D
```

## Screens and Routes

| Route | What Planning Adds |
|---|---|
| `/projects/[projectId]` | The status line: On Track or At Risk with the reason, and the next three deadlines |
| `/projects/[projectId]/schedule` | The Order By column |
| `/projects/[projectId]/tasks` | Installation and Target Completion milestones, and the Order By Dates panel |
| `/projects/[projectId]/orders/[requestId]` | Update the Delivery Date? on supplier replies |
| `/tasks`, `/dashboard` | At Risk and To Order in Needs Attention |
| `/inbox` | At Risk items in Needs You |
| `/calendar`, `/arriving` | At Risk and Needed for Installation on deliveries |
| `/settings/project-templates` | Planning Defaults: the studio's default lead time |

## Code Entry Points

| File | Role |
|---|---|
| `lib/planning/rules.ts` | Pure rules: order by dates, risks, project status, approval shift, template to phases, reading a supplier reply |
| `lib/planning/server.ts` | Database side: settings, installation days, `ensureProjectSchedule`, `estimateOrderDeliveries`, `applyDeliveryDate`, `applyLateApprovals`, `planningAttention`, `projectPlanning` |
| `components/planning/` | The status line, the Order By Dates panel and the Planning Defaults form |
| `components/orders/reply-date.tsx` | Update the Delivery Date? on a reply |

## Data Touched

| Table | Use |
|---|---|
| `project_tasks` | `milestone` marks the Installation and Target Completion tasks |
| `project_phases` | Planned dates, filled only when empty |
| `room_slots` | `order_by_shift_days` after a late approval |
| `line_deliveries`, `line_eta_changes` | Expected delivery and its history |
| `planning_settings` | The studio's default lead time |
| `audit_log` | `planning.schedule_created`, `planning.deliveries_estimated`, `planning.delivery_date_updated`, `planning.approval_late`, shown in the project's activity |

## Permissions

Everything is for studio admins and designers. Order pages and delivery dates from replies need the right to see costs, as ordering does. Planning Defaults need `studio.manage_team`. Clients never see planning.

## How It Works

The installation day is the Installation milestone's date, or the first install day on the calendar, or the target date. Order by dates are worked out each time, never stored, so moving the milestone moves every one of them. A late approval adds days to `order_by_shift_days` and moves any expected delivery for that item through `shiftDependents`, the same rule that moves a task that follows another. Every date that moves writes an audit entry with the project's id.

## Edge Cases and Limits

- Existing projects get milestones only when their dates are next saved. Nothing is backfilled in bulk.
- Orders sent before this feature keep whatever expected delivery they had.
- An item ordered before its approval moves its expected delivery when the late approval arrives.
- A supplier reply with a date and no year is read as the next such date no more than a month before the reply.

## Related

- [Ordering](ordering.md)
- [Dashboard and Inbox](dashboard-and-inbox.md)
- [Selections and Budget](selections-and-budget.md)
