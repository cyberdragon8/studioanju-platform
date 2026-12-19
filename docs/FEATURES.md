# Features

What Studio Anju does, area by area. This page is the map. Each area has its own guide under [features/](features/) with the user flow, screens and routes, code entry points, data touched, permissions and edge cases.

The help centre inside the app (`content/help/`) explains each screen to the people using it. These guides are for whoever maintains it.

## A Project From Start to Finish

```mermaid
flowchart LR
  A["Brief<br/>project, rooms, budget"] --> B["Concept<br/>inspiration, style, proposal"]
  B --> C["Selection<br/>schemes, items, budget and margin"]
  C --> D["Presentation<br/>plans, renders, presentation"]
  D --> E["Approved<br/>client decisions, signature"]
  E --> F["Ordering<br/>supplier orders, invoices, bills"]
  F --> G["Complete"]
```

| Stage | What Happens | Guides |
|---|---|---|
| Brief | Create the project by hand, from a document the client already has, or from a site visit. AI drafts the brief, rooms and budget for the designer to accept | [Projects and Rooms](features/projects-and-rooms.md), [Documents and Brief Import](features/documents-and-brief-import.md), [Site Visits](features/site-visits.md) |
| Concept | Collect inspiration, agree a style, send a proposal | [Inspiration and Moodboard](features/inspiration-and-moodboard.md), [Proposals](features/proposals.md) |
| Selection | AI proposes three schemes per room from real supplier products. Choose one, fine tune it, see budget and margin | [Room Schemes](features/room-schemes.md), [Selections and Budget](features/selections-and-budget.md), [Finishes and Samples](features/finishes-and-samples.md) |
| Presentation | Draw or upload the plan, make renders, build a presentation, send it | [Floor Plans and 3D](features/floor-plans-and-3d.md), [Renders](features/renders.md), [Presentations and Approvals](features/presentations-and-approvals.md), [Live Presenting](features/live-presenting.md) |
| Approved | The client comments, approves and signs | [Presentations and Approvals](features/presentations-and-approvals.md), [E-Signature](features/e-signature.md) |
| Ordering | Check stock, send purchase orders, track delivery, invoice the client, record supplier bills, take payment | [Ordering](features/ordering.md), [Invoices and Bills](features/invoices-and-bills.md), [Card Payments](features/card-payments.md) |
| Complete | Set by hand when the job is done | [Projects and Rooms](features/projects-and-rooms.md) |

How a project moves between stages, and what moves it automatically, is in [Projects and Rooms](features/projects-and-rooms.md).

## Feature Guides

### Projects and Clients

| Guide | Covers |
|---|---|
| [Projects and Rooms](features/projects-and-rooms.md) | Projects, rooms, budgets, stages, the project workspace and its tabs, activity |
| [Clients](features/clients.md) | Client records |
| [Documents and Brief Import](features/documents-and-brief-import.md) | Uploading a document and reading it into a draft brief |
| [Proposals](features/proposals.md) | Writing a client proposal and its PDF |
| [Site Visits](features/site-visits.md) | Photos, voice notes, notes and measurements captured on site |
| [Messages](features/messages.md) | The conversation between a client and the studio |

### Design

| Guide | Covers |
|---|---|
| [Inspiration and Moodboard](features/inspiration-and-moodboard.md) | Links, uploads, Pinterest boards, concept images, style profiles, the moodboard |
| [Room Schemes](features/room-schemes.md) | AI proposed schemes built from real catalogue products |
| [Selections and Budget](features/selections-and-budget.md) | Items, options, client price, margin, the best mix within budget, the schedule PDF |
| [Finishes and Samples](features/finishes-and-samples.md) | The finishes library, finishes on a project, sample requests |
| [Floor Plans and 3D](features/floor-plans-and-3d.md) | Plan upload and AI redraw, the editor, versions, furniture placement, the 3D view |
| [Renders](features/renders.md) | AI room renders from real products |

### Sourcing

| Guide | Covers |
|---|---|
| [Suppliers](features/suppliers.md) | Supplier records, trade discounts, trade portal logins, website imports |
| [Catalogue](features/catalogue.md) | Browsing and searching products, manual entry, CSV price lists, product looks |

### Client Facing

| Guide | Covers |
|---|---|
| [Presentations and Approvals](features/presentations-and-approvals.md) | The presentation builder, one time links, comments, decisions, reminders |
| [Live Presenting](features/live-presenting.md) | Presenting while clients follow on their own devices |
| [E-Signature](features/e-signature.md) | Sending a document to sign and keeping the evidence |
| [Client Portal](features/client-portal.md) | What a client sees when they sign in |

### Money

| Guide | Covers |
|---|---|
| [Ordering](features/ordering.md) | Availability checks, purchase orders, supplier replies, delivery tracking |
| [Planning and Deadlines](features/planning.md) | Milestones, order by dates, expected deliveries and At Risk |
| [Invoices and Bills](features/invoices-and-bills.md) | Client invoices, supplier bills and payments through Xero |
| [Card Payments](features/card-payments.md) | Clients paying an invoice by card |
| [Finance](features/finance.md) | Project profit and loss, GST and BAS guide, ageing, payments |

### Studio and Account

| Guide | Covers |
|---|---|
| [Dashboard and Inbox](features/dashboard-and-inbox.md) | The dashboard and the Needs You feed |
| [Ask AI and Search](features/ask-ai-and-search.md) | The command palette, search and Ask AI |
| [Team, Branding and Security](features/team-branding-and-security.md) | Team members and roles, logos and colours, passkeys and devices |
| [Help Centre](features/help-centre.md) | Help articles, tooltips and support requests |

## Finding Your Way Around the App

The side menu is built in `app/(app)/layout.tsx`. Each link shows only when the role holds the permission.

| Menu Group | Item | Address | Who Sees It |
|---|---|---|---|
| Work | Dashboard | `/dashboard` | Studio roles |
| Work | Inbox | `/inbox` | Studio roles |
| Work | Projects | `/projects` | Studio roles |
| Work | Clients | `/clients` | Studio roles |
| Sourcing | Catalogue | `/catalogue` | Studio roles |
| Sourcing | Suppliers | `/suppliers` | Studio roles |
| Sourcing | Finishes | `/finishes` | Studio roles |
| Studio | Finance | `/finance` | Studio roles |
| Studio | Team | `/settings/team` | Studio admins |
| Studio | Branding | `/settings/branding` | Studio admins |
| Studio | Accounting | `/settings/accounting` | Studio admins |
| Account | Security | `/settings/security` | Everyone |
| Account | Help | `/help` | Everyone |
| Your Project | Home | `/portal` | Clients |
| Your Project | Messages | `/messages` | Clients |

On a phone or an upright tablet the menu is behind a Menu button. Everything about one project hangs off its page, `/projects/[projectId]`, as tabs: Overview, Rooms, Selections, Inspiration, Plans, Renders, Presentations, Proposal, Ordering, Money, Messages and Activity, with Site Visits, Finishes and Documents under More.

Every route is listed in [Routes](reference/routes.md).

## In Development

Features being built on other branches are listed in [Status](STATUS.md). They are not documented here until they merge.

## Adding a Feature Guide

Use the template in [Contributing](CONTRIBUTING.md): summary, What It Does, User Flow, Screens and Routes, Code Entry Points, Data Touched, Permissions, How It Works, Edge Cases and Limits, Related. Then add the guide to the tables above and to the [documentation index](README.md).

## Related

- [Architecture](ARCHITECTURE.md)
- [Data Model](DATA-MODEL.md)
- [Glossary](reference/glossary.md)
