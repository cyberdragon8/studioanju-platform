# Documentation Index

Every document in this folder, with one line each. Start with the Overview group if you are new.

## Overview

| Document | What It Is |
|---|---|
| [Project README](../README.md) | What the platform is, the stack, quick start and repository map |
| [Status](STATUS.md) | What is built, in development, not built and not yet proven against real services |
| [Features](FEATURES.md) | A map of every feature area, with a guide per area |
| [Key Decisions](DECISIONS.md) | The main design decisions, with context and consequences |
| [Glossary](reference/glossary.md) | Studio, money, platform and technical terms explained |

## Architecture

| Document | What It Is |
|---|---|
| [Architecture](ARCHITECTURE.md) | System context, layers, building blocks and folder map |
| [Request Flow](architecture/request-flow.md) | How a request passes through `proxy.ts`, route groups, pages, actions and API routes |
| [Rendering and Caching](architecture/rendering-and-caching.md) | Cache Components as used here, `instant = false`, streaming and refreshing |
| [Authentication](architecture/authentication.md) | Email codes, passkeys, sessions, sign in records and limits |
| [Authorisation](architecture/authorisation.md) | Roles, the permissions helper and the role by permission matrix |
| [Multi-Tenancy](architecture/multi-tenancy.md) | Studios, memberships, studio scoping and the isolation test |
| [Background Work](architecture/background-work.md) | Every Vercel Workflow job and cron route, with trigger and purpose |
| [AI](architecture/ai.md) | The model registry per task, mock mode and what data is sent |
| [File Storage](architecture/storage.md) | The private store, upload tokens and file serving routes |
| [Email and SMS](architecture/email-and-sms.md) | Sending email and texts, capture for tests, supplier replies in |
| [Notifications and Inbox](architecture/notifications-and-inbox.md) | Which events tell whom, and how the Needs You feed is built |
| [Search](architecture/search.md) | Command palette search, catalogue search by words and look, suggestions |
| [Pricing Engine](architecture/pricing-engine.md) | GST, trade cost, client price, margin and the best mix optimiser |
| [Scraping Pipeline](architecture/scraping-pipeline.md) | Supplier import tiers, the task queue, fetching rules and the discontinue rule |
| [Xero Sync](architecture/xero-sync.md) | Connecting, payloads, idempotency, webhooks and the daily check |
| [Card Payments](architecture/card-payments.md) | Hosted checkout, the webhook and recording payments in Xero |
| [E-Signature](architecture/e-signature.md) | Document snapshot, hash, token and evidence |
| [Deployment and Environments](architecture/deployment.md) | Hosts, regions, and what differs between local, preview and production |
| [Data Model](DATA-MODEL.md) | Every table by domain, with entity relationship diagrams |

## Features

| Document | What It Is |
|---|---|
| [Projects and Rooms](features/projects-and-rooms.md) | Projects, rooms, budgets, stages and the project workspace |
| [Clients](features/clients.md) | Client records |
| [Documents and Brief Import](features/documents-and-brief-import.md) | Reading an uploaded document into a draft brief |
| [Proposals](features/proposals.md) | Writing a client proposal and its PDF |
| [Site Visits](features/site-visits.md) | Capturing photos, voice notes, notes and measurements on site |
| [Inspiration and Moodboard](features/inspiration-and-moodboard.md) | Inspiration images, Pinterest boards, style profiles and the moodboard |
| [Messages](features/messages.md) | The conversation between a client and the studio |
| [Suppliers](features/suppliers.md) | Supplier records, trade discounts, trade logins and website imports |
| [Catalogue](features/catalogue.md) | Products, search, manual entry, price lists and product looks |
| [Finishes and Samples](features/finishes-and-samples.md) | The finishes library, finishes on a project and sample requests |
| [Room Schemes](features/room-schemes.md) | AI proposed room schemes from real catalogue products |
| [Selections and Budget](features/selections-and-budget.md) | Items, options, client price, margin, the best mix and the schedule PDF |
| [Floor Plans and 3D](features/floor-plans-and-3d.md) | Plans, the editor, versions, furniture placement and the 3D view |
| [Renders](features/renders.md) | AI room renders from real products |
| [Presentations and Approvals](features/presentations-and-approvals.md) | Building, sharing and approving presentations |
| [Live Presenting](features/live-presenting.md) | Presenting while clients follow on their own devices |
| [E-Signature](features/e-signature.md) | Sending a document to sign |
| [Ordering](features/ordering.md) | Availability checks, purchase orders and supplier replies |
| [Planning and Deadlines](features/planning.md) | Milestones, order by dates, expected deliveries and At Risk |
| [Invoices and Bills](features/invoices-and-bills.md) | Client invoices, supplier bills and payments through Xero |
| [Card Payments](features/card-payments.md) | Clients paying an invoice by card |
| [Finance](features/finance.md) | Project profit and loss, GST and BAS guide, ageing and payments |
| [Client Portal](features/client-portal.md) | What a client sees when they sign in |
| [Dashboard and Inbox](features/dashboard-and-inbox.md) | The dashboard and the Needs You feed |
| [Ask AI and Search](features/ask-ai-and-search.md) | The command palette, search and Ask AI |
| [Team, Branding and Security](features/team-branding-and-security.md) | Team and roles, logos and colours, passkeys and devices |
| [Help Centre](features/help-centre.md) | Help articles, tooltips and support requests |

## Operations

| Document | What It Is |
|---|---|
| [Development Guide](DEVELOPMENT.md) | Local setup, conventions, and recipes for a page, a form, a table, a help article and an AI task |
| [Contributing](CONTRIBUTING.md) | Branching, what a pull request must include, the review checklist and documentation rules |
| [Testing](operations/testing.md) | Unit tests, browser tests, mock modes and the shared database caveat |
| [Deployment and Release](operations/deployment.md) | The path from a branch to production, checks and rollback |
| [Migrations](operations/migrations.md) | Changing the database structure safely |
| [Monitoring and Logs](operations/monitoring.md) | Where to look and what each log line means |
| [Troubleshooting](operations/troubleshooting.md) | Common problems, causes and fixes |
| [Security and Data Handling](SECURITY.md) | Protections, what is stored where, what goes to AI providers, known gaps |
| [Launch Runbook](LAUNCH.md) | Setting up an environment and the checks against real services |
| [Integrations](INTEGRATIONS.md) | Each outside service, its code, setup and fallback |

## Reference

| Document | What It Is |
|---|---|
| [Routes](reference/routes.md) | Every page route and API route, its purpose and who can reach it |
| [Page Titles and Metadata](reference/metadata.md) | Every page's title, description, robots and share tags, and the icons, manifest and share picture |
| [Server Actions](reference/server-actions.md) | Every server action by file, with its permission |
| [Webhooks and Cron](reference/webhooks-and-cron.md) | Every webhook and scheduled job, how each is verified and what it does |
| [Environment Variables](ENVIRONMENT.md) | Every variable: name, required or optional, purpose and where it is used |
| [Scripts](reference/scripts.md) | Every npm script and the seed script |
| [Glossary](reference/glossary.md) | Terms used in the studio and in the code |

## Historical Records

These record what was planned at the time. They are not kept up to date and should not be edited.

| Document | What It Is |
|---|---|
| [Original Build Plan](PLAN.md) | The plan the first build followed |
| [specs/](specs/) | Design specifications written before a feature was built |
| [superpowers/](superpowers/) | Implementation plans written before a feature was built |

## Diagrams

Diagrams are Mermaid code blocks, which GitHub draws. The main flows and where to find them:

| Flow | Document |
|---|---|
| System context | [Architecture](ARCHITECTURE.md) |
| Request through `proxy.ts`, a page and a server action | [Request Flow](architecture/request-flow.md) |
| Sign in with an email code and with a passkey | [Authentication](architecture/authentication.md) |
| Project lifecycle stages | [Projects and Rooms](features/projects-and-rooms.md) |
| Creating a project from a document | [Documents and Brief Import](features/documents-and-brief-import.md) |
| AI room schemes | [Room Schemes](features/room-schemes.md) |
| Supplier import | [Suppliers](features/suppliers.md), [Scraping Pipeline](architecture/scraping-pipeline.md) |
| Recommendation and budget optimisation | [Selections and Budget](features/selections-and-budget.md) |
| Render generation | [Renders](features/renders.md) |
| Presentation share link and client approval | [Presentations and Approvals](features/presentations-and-approvals.md) |
| E-signature | [E-Signature](features/e-signature.md) |
| Supplier order request and inbound reply | [Ordering](features/ordering.md) |
| Xero invoice and payment sync | [Invoices and Bills](features/invoices-and-bills.md), [Xero Sync](architecture/xero-sync.md) |
| Card payment and webhook | [Card Payments](features/card-payments.md) |
| Background jobs and cron | [Background Work](architecture/background-work.md) |
| Deployment and environments | [Deployment and Environments](architecture/deployment.md) |
| Entity relationships per domain | [Data Model](DATA-MODEL.md) |

## Keeping These Documents Right

- The code is the source of truth. When the two disagree, fix the document.
- Change the document in the same pull request as the code.
- [Data Model](DATA-MODEL.md) and [Routes](reference/routes.md) mirror the schema and the `app/` folder. Regenerate or update them when either changes.
- The rules for writing these documents are in [Contributing](CONTRIBUTING.md).
