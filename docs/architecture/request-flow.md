# Request Flow

How a request travels from the browser to the database, and where each check happens.

## The Short Version

1. `proxy.ts` runs first on page requests. It handles host redirects and a quick cookie check.
2. The page, server action or API route reads the real session and checks permission on the server.
3. Every query filters by the studio from that session.

The check in step 1 is a convenience. Steps 2 and 3 are the security boundary.

## Proxy

`proxy.ts` is the Next.js 16 name for the middleware file. It exports a `proxy` function and a `config.matcher`.

```mermaid
flowchart TD
  A["Request arrives"] --> M{"Path matches the matcher"}
  M -- No --> PASS["Handled without the proxy"]
  M -- Yes --> H1{"Host is app host and path is root"}
  H1 -- Yes --> D["Redirect to /dashboard"]
  H1 -- No --> H2{"Host is root or www and path is an app path"}
  H2 -- Yes --> R["Redirect to the same path on the app host"]
  H2 -- No --> P{"Path is protected and no session cookie"}
  P -- Yes --> S["Redirect to /sign-in"]
  P -- No --> N["Continue to the route"]
```

| Part | Detail |
|---|---|
| Matcher | Every path except `/api`, `/_next/static`, `/_next/image`, `/brand`, `/favicon.ico` and `/.well-known/workflow/` |
| Root domain | `NEXT_PUBLIC_ROOT_DOMAIN`, defaulting to `studioanju.com.au`. The app host is `app.` plus the root domain |
| App paths | `/present`, `/sign`, `/dashboard`, `/inbox`, `/projects`, `/clients`, `/catalogue`, `/suppliers`, `/finishes`, `/finance`, `/portal`, `/messages`, `/settings`, `/help`, `/sign-in`. Requested on the root or `www.` host, they are redirected to the app host |
| Protected paths | The app paths without `/present`, `/sign` and `/sign-in` |
| Cookie check | Looks for `better-auth.session_token` or `__Secure-better-auth.session_token`. It only checks that a cookie exists, not that it is valid |

On other hosts, such as `localhost` and Vercel preview addresses, no host redirect applies and every route is served from the one host.

Because `/api` is outside the matcher, API routes never pass through the proxy. Each one does its own check.

## Route Groups

A route group is a folder in brackets. It organises files and shares a layout without changing the address.

| Group or Folder | Layout | Session | Contents |
|---|---|---|---|
| `app/(app)/` | `app/(app)/layout.tsx`: side menu, top bar, inbox bell, command palette, footer | Required | The workspace for the studio and the portal for clients |
| `app/(app)/projects/[projectId]/` | A nested layout: project header, key facts and tabs | Required, plus `projects.manage` | Every project page |
| `app/(auth)/` | None of its own | Not required | `/sign-in` |
| `app/present/` | None | Decided by presentation access | One time link entry, the presentation, live presenting |
| `app/sign/` | None | Decided by the signing token | Signing from an emailed link |
| `app/privacy/`, `app/terms/`, `app/page.tsx` | Root layout only | Not required | Legal pages and the holding page |
| `app/api/` | Not applicable | Each handler decides | Route handlers |

The `(app)` layout picks the menu from the role. Studio roles see Work, Sourcing, Studio and Account groups, with each link shown only if `can(actor, action)` allows it. Clients see Home, Messages, Help and Security.

## A Page Request

```mermaid
sequenceDiagram
  participant B as Browser
  participant X as proxy.ts
  participant L as App layout
  participant P as Page
  participant S as lib/auth/session.ts
  participant DB as Postgres

  B->>X: GET /projects/123/schedule
  X->>X: Session cookie present
  X->>L: Continue
  L->>S: requireContext
  S->>DB: Read session and first membership
  DB-->>S: user, studio, role
  L-->>B: Shell streams in
  P->>S: requirePermission projects.manage
  S-->>P: ctx
  P->>DB: Load project where id and studio match
  DB-->>P: Project or nothing
  P-->>B: Page, or Not Found
```

Notes:

- `getContext` is wrapped in React `cache`, so the layout, the nested layout and the page share one session lookup per request.
- `requireContext` redirects to `/sign-in` when there is no session or no membership.
- `requirePermission(action)` redirects to `/dashboard` when the role lacks the permission.
- Project pages call `loadProject(params)` from `lib/projects/load.ts`. It requires `projects.manage`, checks the id is a UUID, loads the project filtered by studio, and shows Not Found otherwise. An id from another studio therefore looks the same as an id that does not exist.

## A Server Action

Server actions are how every write happens. See [Server Actions](../reference/server-actions.md) for the list.

```mermaid
sequenceDiagram
  participant F as Form in the browser
  participant A as Server action
  participant S as lib/auth/session.ts
  participant V as lib/validation
  participant DB as Postgres

  F->>F: Validate with the zod schema
  F->>A: Call the action with the values
  A->>S: requirePermission
  S-->>A: ctx
  A->>V: safeParse with the same schema
  alt Input invalid
    A-->>F: ok false with fieldErrors
  else Input valid
    A->>DB: Write, filtered by ctx.studio.id
    A->>DB: Insert audit_log entry
    A-->>F: ok true
    F->>F: router.refresh
  end
```

Expected problems are returned as `{ ok: false, fieldErrors }` or `{ ok: false, formError }`. Field errors use the form's own field names, so each message lands beside the right field. Actions do not throw for expected problems.

## An API Route

Route handlers under `app/api/` fall into a few kinds, each with its own check.

| Kind | Check | Examples |
|---|---|---|
| Private files and PDFs | `getContext()` then `can(...)`, then the record is loaded by id and studio | `/api/renders/[renderId]/image`, `/api/projects/[projectId]/schedule-pdf` |
| Presentation assets | `getViewer(presentationId)` from `lib/presentations/access.ts` | `/api/present/[presentationId]/image` |
| Upload tokens | Session, `projects.manage`, project in the studio, path under the project's prefix | `/api/uploads` |
| Webhooks | A signature over the raw body, checked against a secret | `/api/webhooks/stripe`, `/api/webhooks/xero`, `/api/webhooks/resend-inbound` |
| Cron | `Authorization: Bearer` with `CRON_SECRET` | `/api/cron/*` |
| Sign in | Better Auth's own handler, with a bot check on the code request | `/api/auth/[...all]` |
| Public | None. Serves only studio logos | `/api/branding/[studioId]/[which]` |

The full list is in [Routes](../reference/routes.md).

## Errors

- A missing or foreign record calls `notFound()`, which renders `app/not-found.tsx`.
- An unexpected error renders `app/error.tsx`, which shows a reference. The same reference, the error digest, is written to the logs by `instrumentation.ts` as a JSON line with `event` set to `request_error`. See [Monitoring](../operations/monitoring.md).

## Security Headers

`next.config.ts` adds headers to every response (from `lib/net/security-headers.ts`): a content security policy, HSTS, no content type sniffing, no framing, a `no-referrer` referrer policy and a permissions policy that switches off camera, microphone, location, payment and USB. See [Security](../SECURITY.md).

## Related

- [Authentication](authentication.md)
- [Authorisation](authorisation.md)
- [Multi-Tenancy](multi-tenancy.md)
- [Rendering and Caching](rendering-and-caching.md)
