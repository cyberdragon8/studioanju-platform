# Integrations

Each outside service Studio Anju depends on: what it is used for, where the code is, how it is set up, and how it behaves when it is not set up. Environment variable names are in [Environment Variables](ENVIRONMENT.md).

## Summary

| Service | Used For | Code | Mock or Fallback |
|---|---|---|---|
| Neon Postgres | All records | `lib/db/` | None |
| Vercel Blob | Files | `lib/storage/`, `app/api/uploads/route.ts` | None |
| Vercel AI Gateway | All AI | `lib/ai/`, `lib/ask/` | `AI_MOCK` |
| Vercel Workflow | Background jobs | `workflows/`, `lib/jobs/start.ts` | Runs the work after the response if a job cannot be queued |
| Vercel Cron | Scheduled jobs | `vercel.ts`, `app/api/cron/` | None |
| Vercel BotID | Bot check on the sign in code request | `instrumentation-client.ts`, `app/api/auth/[...all]/route.ts` | Skipped off Vercel. Logs only until enforced |
| Vercel Analytics and Speed Insights | Usage and speed | `app/layout.tsx` | None |
| Resend | Email out, supplier replies in | `lib/email/`, `app/api/webhooks/resend-inbound/route.ts`, `lib/orders/webhook.ts` | Prints to the terminal locally. Capture file for tests |
| MessageMedia | SMS to clients | `lib/sms/index.ts` | Skipped when not set up. Capture file for tests |
| Xero | Invoices, bills, payments | `lib/xero/`, `app/api/xero/`, `app/api/webhooks/xero/route.ts` | `XERO_MOCK` |
| Stripe | Card payments | `lib/payments/`, `app/api/webhooks/stripe/route.ts` | `STRIPE_MOCK` |
| Oxylabs | Proxy for supplier imports only | `lib/scraping/supplier-fetch.ts` | Imports go direct |
| Pinterest | Reading public boards | `lib/inspiration/pinterest.ts`, `lib/inspiration/pinterest-sync.ts` | None needed. No account or key |
| Supplier websites | Product imports | `lib/scraping/` | None |

Whether each has been proven against the real service is tracked in [Status](STATUS.md).

## Neon Postgres

- **Code:** `lib/db/index.ts`. Drizzle over Neon's HTTP driver. The client is created on first use, so builds and tests that never touch the database need no connection string.
- **Region:** Sydney.
- **Know this:** the HTTP driver has no interactive transactions. Anything that must not race is written as one statement. Examples are spending a one time link, the rate limit counter and moving a project stage. Several statements that belong together can be sent as one `db.batch`.
- **Extension:** `vector`, enabled by migration `0002`, for matching by style.
- **Migrations:** see [Migrations](operations/migrations.md).

## Vercel Blob

- **Code:** `lib/storage/`, `app/api/uploads/route.ts`.
- **Store:** private.
- **How uploads work:** the browser asks `/api/uploads` for a token, sending which project and what kind of file. The route checks the person and the project, then issues a token limited to that path, those file types and a size limit. The browser uploads straight to the store.
- **Detail:** [File Storage](architecture/storage.md).

## Vercel AI Gateway

- **Code:** `lib/ai/`. Models are named once, in `lib/ai/models.ts`.
- **Changing a model:** change the name there. If it is the embedding model, the vector size must stay 1,536 or every stored vector must be remade.
- **Cost:** renders are the main spend. Set a budget and alert on the AI Gateway page in Vercel.
- **Data location:** content sent to AI is processed by model providers overseas. This must be stated in the privacy policy.
- **Detail:** [AI](architecture/ai.md).

## Vercel Workflow and Cron

- **Code:** `workflows/`, `lib/jobs/start.ts`, `app/api/cron/`, schedules in `vercel.ts`.
- **Cron guard:** every scheduled route checks `Authorization: Bearer` with `CRON_SECRET`.
- **Workflow endpoints** under `/.well-known/workflow/` are excluded from `proxy.ts`.
- **Detail:** [Background Work](architecture/background-work.md).

## Vercel BotID

- **Code:** `instrumentation-client.ts` attaches the check in the browser. `app/api/auth/[...all]/route.ts` asks for the verdict on the server.
- **What it does:** checks the request that sends a sign in code. It only logs until `BOTID_ENFORCE` is `1`. If the check itself fails, the sign in goes ahead.
- **Detail:** [Authentication](architecture/authentication.md).

## Resend

- **Sending:** needs `RESEND_API_KEY` and a verified sending domain.
- **Supplier replies:** each request is sent with a reply address `orders+<token>@<INBOUND_EMAIL_DOMAIN>`. Resend receives the reply and posts it to the webhook, which checks the signature, finds the request by the token and files the message on it.
- **To set up replies:** add an inbound domain in Resend, point its webhook for received email at `https://app.<root domain>/api/webhooks/resend-inbound`, and copy the signing secret into `RESEND_WEBHOOK_SECRET`.
- **Not confirmed:** the field names read from the inbound payload (`to`, `cc`, `from`, `subject`, `text`, `email_id`) follow Resend's documentation. Whether they have been checked against a real delivery is not confirmed in code.
- **Detail:** [Email and SMS](architecture/email-and-sms.md), [Ordering](features/ordering.md).

## MessageMedia

- **Code:** `lib/sms/index.ts`.
- **Used for:** telling a client a presentation is ready, and its reminder. Nothing else sends a text.
- **Numbers:** Australian mobiles are converted to international form. Anything else is skipped.

## Xero

- **Code:** `lib/xero/`, `app/api/xero/`, `app/api/webhooks/xero/route.ts`, `app/(app)/settings/accounting/`, `app/(app)/projects/[projectId]/money/`.
- **Setup:** the steps are in [Launch Runbook](LAUNCH.md) under Setting Up the Xero App.
- **Connect flow:** `/api/xero/connect` sets a signed, ten minute cookie and sends the admin to Xero. `/api/xero/callback` checks the cookie against the returned state and the signed in person, swaps the code for tokens, picks the organisation just approved, and saves it.
- **Files to read first:** `payloads.ts` (what is sent, pure and tested), `sync.ts` (when it is sent), `client.ts` (tokens and errors).
- **Pretend Xero:** `mock.ts`, on when `XERO_MOCK` is `1` outside production. `/api/xero/mock-pay` marks one of its documents paid and exists only in that mode.
- **Detail:** [Xero Sync](architecture/xero-sync.md), [Invoices and Bills](features/invoices-and-bills.md).

## Stripe

- **Code:** `lib/payments/stripe.ts`, `lib/payments/complete.ts`, `lib/payments/amounts.ts`, `app/api/webhooks/stripe/route.ts`, `app/(app)/portal/pay-actions.ts`.
- **What it does:** a client pays what is owing on an invoice on Stripe's hosted checkout page. Card details never reach the app.
- **Setup:** set `STRIPE_SECRET_KEY`. Add a webhook to `/api/webhooks/stripe` sending `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `checkout.session.expired`, and copy its signing secret into `STRIPE_WEBHOOK_SECRET`. Choose the account card payments are recorded against on the Accounting screen.
- **Test mode:** a test mode key takes no real money, and the settings screen says so.
- **Pretend checkout:** on when `STRIPE_MOCK` is `1` outside production, served by `/api/payments/mock-checkout`.
- **One account for the platform:** the keys are environment variables, so every studio on a deployment shares one Stripe account.
- **Detail:** [Card Payments](architecture/card-payments.md), [Card Payments guide](features/card-payments.md).

## Oxylabs

- **Code:** `lib/scraping/supplier-fetch.ts`.
- **Used for:** supplier imports only, and only for suppliers with the proxy switched on in their import settings. It is not used for Pinterest, link previews or anything else.
- **Detail:** [Scraping Pipeline](architecture/scraping-pipeline.md).

## Pinterest

- **Code:** `lib/inspiration/pinterest.ts`, `lib/inspiration/pinterest-sync.ts`.
- **How:** reads the public feed of a board. No Pinterest account or API key is involved. Secret boards cannot be read. Pinterest decides how many pins a feed returns.
- **Detail:** [Inspiration and Moodboard](features/inspiration-and-moodboard.md).

## Supplier Websites

- **Code:** `lib/scraping/`.
- **Manners:** identifies itself as the bot `Mozilla/5.0 (compatible; CatalogueReader/1.0)` (`lib/net/user-agent.ts`), obeys robots rules (for `CatalogueReader`, the earlier name `StudioAnjuBot`, or `*`), and spaces its requests. It never poses as a browser, never changes its name per site, and never hides behind rotating addresses.
- **Detail:** [Scraping Pipeline](architecture/scraping-pipeline.md), [Suppliers](features/suppliers.md).

## Adding an Integration

1. Keep all of its code in one folder under `lib/`.
2. Read its settings from environment variables, and make the app behave sensibly when they are missing.
3. Give it a mock mode that is ignored when `NODE_ENV` is `production`.
4. Verify any webhook by a signature over the raw body, and make the handler safe to repeat.
5. Encrypt any stored credential with `lib/crypto/secret-box.ts`.
6. Add it to this page, to [Environment Variables](ENVIRONMENT.md) and to [Status](STATUS.md).

## Related

- [Environment Variables](ENVIRONMENT.md)
- [Webhooks and Cron](reference/webhooks-and-cron.md)
- [Launch Runbook](LAUNCH.md)
- [Status](STATUS.md)
