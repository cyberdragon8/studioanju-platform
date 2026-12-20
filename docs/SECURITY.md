# Security and Data Handling

What protects Studio Anju and its data, where each protection lives in the code, what data is stored where, and what is still to do.

## What Is Being Protected

| Kind | Examples |
|---|---|
| Client information | Names, addresses, briefs, plans of their homes, photos, voice notes, budgets, signatures |
| Commercial information | Trade prices, supplier discounts and margin. Clients must never see these |
| Access | Supplier trade logins, the Xero connection, people's accounts |

## Who Can See What

| Protection | How | Where |
|---|---|---|
| One studio cannot see another's data | Every table has `studio_id` and every query filters on it. Ids from the browser are matched with the studio, so a guessed id finds nothing | `lib/auth/session.ts`, every `queries.ts`. `tests/isolation.test.ts` guards new tables. Browser tests try another studio's records and expect Not Found |
| Roles | One permission matrix, checked on the server in every page and action | `lib/auth/permissions.ts`, `tests/permissions.test.ts` |
| Clients never see cost, supplier or margin | What a client sees is built from client prices only, on the server | `lib/presentations/content.ts`, `lib/portal/`. `e2e/presentations.spec.ts` searches the client's pages for cost and supplier text |
| A client sees only their own projects | Membership of the project is required | `project_members`, `lib/presentations/access.ts` |

See [Authorisation](architecture/authorisation.md) and [Multi-Tenancy](architecture/multi-tenancy.md).

## Signing In

| Protection | Detail |
|---|---|
| No passwords | Email one time codes and optional passkeys. Nothing to reuse or leak |
| Invitation only | Sign up is off. A code request for an unknown address creates nothing, and the screen says the same thing either way |
| Codes | Six digits, stored hashed, ten minute life, five attempts |
| Passkeys | Can only be added while signed in. The person is emailed when one is added. Email codes cannot be turned off, so there is always a way back in |
| Sessions | Fourteen days, in Postgres, in an http only cookie. A person can sign out any of their devices. An admin can sign a team member out everywhere |
| Sign in history | Every sign in and failed code is recorded with device and approximate place, shown to the person and to studio admins, and deleted after twelve months |
| Bot check | Vercel BotID on the code request. Logs only until `BOTID_ENFORCE` is `1` |

See [Authentication](architecture/authentication.md).

## Request Limits

Counted in the `rate_limits` table so they hold across server instances. The app's own limits are in `lib/security/rate-limit.ts`. Each count is one SQL statement, so two requests arriving together cannot both slip under a limit. Limits on sign in routes are Better Auth's, set in `lib/auth/index.ts`.

| What | Limit | Keyed By |
|---|---|---|
| Sign in codes to one email address | 5 per 15 minutes | Email address |
| Code requests | 6 per 5 minutes | Network address |
| Code attempts | 12 per 5 minutes | Network address |
| Passkey sign in attempts | 20 per 5 minutes | Network address |
| Passkey registration starts | 10 per 5 minutes | Network address |
| Any other sign in route | 30 per minute | Network address |
| One time presentation link tries | 20 per 10 minutes | Network address |
| Live presentation joins | 30 per 10 minutes | Network address |
| Signing link tries | 30 per 10 minutes | Network address |
| Project messages sent | 20 per 10 minutes | Person |
| Card payment starts | 10 per 10 minutes | Person |
| Sends to Xero | 40 per minute | Person |
| Ask AI questions | 30 per hour | Person |
| Support requests | 5 per hour | Person |

Better Auth's limits are on only when `NODE_ENV` is `production`. The app's own are always on unless `RATE_LIMITS` is `off` outside production.

## Links That Work Without an Account

| Link | Protection |
|---|---|
| One time presentation link | The token is 32 random bytes and only its hash is stored. It is spent by one database statement that succeeds only while unused, so two people opening it at once cannot both get in. It is spent when the visitor presses Open, not when the page loads, so an email scanner does not use it up. The session it becomes is limited to that one presentation and ends when the link would have expired. A designer can revoke it |
| Signing link | Only a hash of the token is stored. It is cleared when the request is cancelled. The request is claimed by one conditional statement when signed |
| Live presentation join code | Six digits, unique among live sessions. The code grants no access by itself. The joiner must already be allowed to view the presentation |

See [Presentations and Approvals](features/presentations-and-approvals.md) and [E-Signature](architecture/e-signature.md).

## Secrets at Rest

Supplier trade logins, the session cookies from signing in to a trade portal, and Xero tokens are encrypted with AES-256-GCM before they are stored (`lib/crypto/secret-box.ts`). The key is `CREDENTIALS_KEY`, held only in the hosting environment. Secrets are decrypted only at the moment of use and are never sent to the browser or written to logs.

Losing `CREDENTIALS_KEY` means supplier logins must be entered again and Xero reconnected.

## Addresses People Supply

A link to inspiration, a Pinterest board, a product picture or a supplier site is an address the server is asked to fetch. `lib/net/safe-fetch.ts` is the only way to do that. It:

- allows only http and https, and refuses addresses with a username or password
- resolves the name and refuses private, loopback, link local, carrier grade and cloud metadata addresses, including IPv6 and IPv4 written as IPv6
- follows redirects itself, up to five, and checks every hop the same way
- caps the size of what it will read and how long it will wait

A trade portal session is only ever sent to the portal's own site.

## Files

- The file store is private. Nothing has a public address apart from studio logos, which are public by nature.
- Uploads get a short lived token limited to one project's path, an allowed list of file types and a size limit: 15 MB for images, 25 MB for documents, plans and audio.
- Images are checked by their content, not their name or declared type.
- Every file is served by a route that first checks the studio.

See [File Storage](architecture/storage.md).

## Webhooks and Scheduled Jobs

| Endpoint | Check |
|---|---|
| `/api/webhooks/resend-inbound` | Signature over id, timestamp and body, with a timestamp window. A repeat delivery is stored once |
| `/api/webhooks/stripe` | Stripe's signature check against the signing secret. A repeat event finds the payment already recorded |
| `/api/webhooks/xero` | HMAC of the exact body with the app's webhook key, compared in constant time |
| `/api/public/enquiry` | HMAC of timestamp and exact body with `ENQUIRY_SECRET`, compared in constant time, with a five minute window. Answers 404 until the secret is set. A repeat enquiry is stored once |
| `/api/cron/*` | `CRON_SECRET` bearer token |
| `/api/xero/callback` | Signed state cookie, ten minute life, and it must be the same person in the same studio who started |

See [Webhooks and Cron](reference/webhooks-and-cron.md).

## Card Payments

Card details are entered on the payment provider's own hosted page. They never reach the app and are never stored. The app keeps the amount, the time and the provider's references. The amount is always worked out on the server from what is still owing.

## AI

- Material sent to a model is described as content to read, not instructions to follow, in every system prompt.
- A model picks only from a numbered list of real records. A number it invents is dropped.
- Every AI result is a draft. Nothing reaches a client or supplier without a designer sending it.
- Ask AI is read only, scoped to the caller's studio, and has cost fields removed for anyone who may not see costs.

## Browser Protections

Sent with every response (`next.config.ts`):

| Header | Value in Summary |
|---|---|
| Content-Security-Policy | The app's own files, pictures over https, the file store for uploads and Vercel analytics. No framing, no plugins, forms post only to the app |
| Strict-Transport-Security | Two years, including subdomains, preload |
| X-Content-Type-Options | `nosniff` |
| X-Frame-Options | `DENY` |
| Referrer-Policy | `no-referrer`, so no other site (a supplier, a map, an invoice page) can see that a visit or a picture request came from the platform. Every page also carries `<meta name="referrer" content="no-referrer">`, and outside links carry `rel="noreferrer noopener"` |
| Permissions-Policy | Camera, microphone, location, payment and USB switched off |

The headers live in `lib/net/security-headers.ts` (checked by `tests/security-headers.test.ts`). The app makes no plain form posts that check the `Origin` header (a `no-referrer` policy sends `Origin: null` on those); server actions and sign in use script requests, which keep the real origin.

`e2e/hardening.spec.ts` checks the headers and fails if the policy blocks anything the main screens load.

## Records

| Record | What It Holds |
|---|---|
| `audit_log` | Who did what, for actions that matter: team changes, sends, approvals, stage moves, Xero and security events |
| `sign_in_events` | Each sign in and failed code |
| `xero_sync_log` | What was sent to and read from Xero and whether it worked |
| `scrape_runs` | Each supplier import, with a log |
| Signature evidence | Typed name, optional drawn signature, the words agreed to, time, network address and device, with a hash of the document |
| Runtime logs | Every failed request, with a reference the person also sees |

## What Is Stored Where

| Data | Where | Location |
|---|---|---|
| All records | Neon Postgres | Sydney |
| Files: documents, plans, photos, voice notes, renders, product pictures, logos | Vercel Blob, private store | The existing notes record Sydney. Not confirmed in code |
| Application code and functions | Vercel, region `syd1` | Sydney |
| Sign in codes | Postgres, hashed | Sydney |
| Passkeys | Postgres, public half only. The private half never leaves the person's device | Sydney |
| Supplier logins and Xero tokens | Postgres, encrypted | Sydney |
| Card details | Not stored. Held by the payment provider | The provider's systems |
| Invoices, bills and contacts sent to Xero | Xero | Xero's systems |
| Emails and texts sent | The email and SMS providers | The providers' systems |

## What Goes to AI Providers

AI features send content to model providers overseas through the Vercel AI Gateway. That means client content leaves Australia when AI is used.

| Sent | When |
|---|---|
| Uploaded documents, which may contain a client's name, contact details, address and budget | A document is read into a brief |
| Photos of rooms, inspiration images, floor plans | Images are analysed, plans are redrawn, renders are made |
| Voice notes and site notes | A site visit is processed |
| The brief, scope, constraints, room details and style | Proposals, style profiles, room needs, ranking and schemes |
| Product names, descriptions and photos | Catalogue upkeep and renders |
| Questions typed into Ask AI and the studio records its tools return | Ask AI is used |

Trade cost and margin are not sent for ranking, schemes or renders. The full table by task is in [AI](architecture/ai.md).

The privacy policy at `/privacy` must say that data is stored in Sydney and that AI features send content to model providers overseas. Keep it in step with this page.

## Retention

| Data | Kept For |
|---|---|
| Sign in records | Twelve months, then deleted by a daily job |
| Rate limit counters | A day after they finish |
| Sign in codes | Ten minutes of validity |
| Ask AI conversations | Not stored |
| Files | Until the record that owns them is deleted. Not versioned |
| Everything else | Until deleted. No other retention periods are defined in code |

## Known Gaps

Carried over from the earlier version of this page. Whether each has since been closed is not confirmed in code, because most are settings outside the repository.

| Gap | Risk | What To Do |
|---|---|---|
| A full code review for bugs was started and paused | Unknown defects | Finish it |
| One database for production, previews and local work | A mistake in a preview or on a laptop changes real data | Give previews their own database branch. See [Migrations](operations/migrations.md) |
| Database plan and backup history | Short backup history on a free plan | Use a plan with at least seven days of history |
| The content policy allows inline scripts | Weaker protection against injected script | Needed by Next.js as configured. Could be tightened with nonces |
| AI providers are overseas | Client content leaves Australia when AI is used | Say so in the privacy policy |
| Files are not versioned | A deleted project's files are gone | Accept, or add a retention period before deletion |
| No independent security test | Unknown | Arrange one before handling many clients' data |
| Purchase order numbers are not unique in the database | Two orders drafted at the same moment could share a number | Add a unique constraint |

## Reporting a Problem

Send security concerns to the address set in `SUPPORT_EMAIL`, or use Contact Support in the app.

## Related

- [Authentication](architecture/authentication.md)
- [Authorisation](architecture/authorisation.md)
- [Multi-Tenancy](architecture/multi-tenancy.md)
- [AI](architecture/ai.md)
- [Launch Runbook](LAUNCH.md)
