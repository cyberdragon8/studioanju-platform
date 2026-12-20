# Environment Variables

Every environment variable the code reads: its name, whether it is required, what it does and where it is used.

This page lists names only. Values are never written in the repository or in these documents. Set them in Vercel for Production and Preview, and pull them locally with `vercel env pull .env.local`. Never commit `.env.local`. `.env.example` lists the names a new developer needs.

"Without it" says what happens when a variable is missing, so you can tell what is safe to leave until later.

## Required

| Variable | What It Does | Used In | Without It |
|---|---|---|---|
| `DATABASE_URL` | Postgres connection string, pooled. Added by the Neon integration | `lib/db/index.ts`, `drizzle.config.ts` | The first database call throws "DATABASE_URL is not set" |
| `BETTER_AUTH_SECRET` | Signs sessions, and signs the state cookie used while connecting Xero | `lib/auth/index.ts`, `lib/xero/oauth.ts` | Sign in does not work |
| `BLOB_READ_WRITE_TOKEN` | Access to the private file store. Added by the Vercel Blob integration | Read by the `@vercel/blob` package, not by name in the code | Uploads and stored pictures fail |
| `CREDENTIALS_KEY` | 32 random bytes, base64 encoded. Encrypts supplier trade logins, trade portal sessions and Xero tokens | `lib/crypto/secret-box.ts` | Saving a supplier login or connecting Xero fails. If this key is lost, supplier logins must be entered again and Xero reconnected |
| `CRON_SECRET` | Vercel sends it as a bearer token with scheduled jobs | The four routes under `app/api/cron/` | Scheduled jobs answer 401 and do nothing |
| `RESEND_API_KEY` | Sends all email | `lib/email/index.ts` | Required in production, where sending throws without it, so nobody can sign in. Optional locally, where emails print to the terminal |

AI calls go through the Vercel AI Gateway. On Vercel the deployment is authenticated automatically, and locally `vercel env pull` provides the credential. The AI SDK reads it. No AI credential is read by name in the code.

## Optional With a Default

| Variable | What It Does | Used In | Default |
|---|---|---|---|
| `DATABASE_URL_UNPOOLED` | Direct database connection for migrations | `drizzle.config.ts` | Falls back to `DATABASE_URL` |
| `NEXT_PUBLIC_ROOT_DOMAIN` | The root domain. The `app.` and `www.` hosts are derived from it | `proxy.ts`, `lib/auth/index.ts`, `lib/metadata/index.ts`, `app/api/cron/presentation-reminders/route.ts`, `app/api/webhooks/resend-inbound/route.ts` | `studioanju.com.au` |
| `EMAIL_FROM` | The From line on outgoing email | `lib/email/index.ts` | A no-reply address on the root domain |
| `NEXT_PUBLIC_APP_URL` | Address used by the Sign In link on the public holding page | `app/page.tsx` | Empty, so the link is relative. Leave unset unless the public site is served from a different address to the app |
| `CATALOGUE_TIMING` | Set to `1`: each catalogue search writes one line to the server log with how long the vector, text, look and card steps took | `lib/catalogue/timing.ts` | Off |
| `CATALOGUE_ROLLUPS` | Set to `off`: the catalogue works out prices and product codes from the options table instead of the figures stored on each product. For comparing the two, or as a way back | `lib/catalogue/queries.ts` | Stored figures are used |

## Sign In

| Variable | Required | What It Does | Used In | Without It |
|---|---|---|---|---|
| `BETTER_AUTH_URL` | Recommended in production | The address people use to reach the app | `lib/auth/index.ts` | Worked out from Vercel's own variables, which suits previews. Set it for production before anyone adds a passkey |
| `PASSKEY_RP_ID` | Optional | The site name passkeys are tied to | `lib/auth/index.ts` | The host in the base address |
| `BOTID_ENFORCE` | Optional | Set to `1` to block sign in code requests judged automated | `app/api/auth/[...all]/route.ts` | They are logged, not blocked |

## Email and SMS

| Variable | Required | What It Does | Used In | Without It |
|---|---|---|---|---|
| `SUPPORT_EMAIL` | Optional | Where support requests are emailed | `app/(app)/help/support/actions.ts` | Requests are saved but nobody is emailed |
| `INBOUND_EMAIL_DOMAIN` | Optional | Domain for supplier reply addresses | `app/(app)/projects/order-actions.ts` | Replies go to the designer's own inbox and are not filed on the request |
| `RESEND_WEBHOOK_SECRET` | Optional | Checks inbound reply webhooks | `app/api/webhooks/resend-inbound/route.ts` | Inbound replies are refused |
| `MESSAGEMEDIA_API_KEY` | Optional | SMS provider key | `lib/sms/index.ts` | Text messages are skipped. Email still goes |
| `MESSAGEMEDIA_API_SECRET` | Optional | SMS provider secret | `lib/sms/index.ts` | Text messages are skipped. Email still goes |
| `MESSAGEMEDIA_SENDER` | Optional | Sender name shown on texts | `lib/sms/index.ts` | The provider's default sender |
| `PLATFORM_OPERATOR_NAME` | Set before launch | The business that runs the platform, named in the footer of platform emails to studio users (sign in codes, security notices, summaries) | `lib/email/identity.ts` | "Studio Anju" |
| `PLATFORM_OPERATOR_ABN` | Set before launch | That business's ABN, shown in the same footer | `lib/email/identity.ts` | No ABN is shown |
| `PLATFORM_OPERATOR_ADDRESS` | Set before launch | Its postal or street address | `lib/email/identity.ts` | No address is shown |
| `PLATFORM_OPERATOR_EMAIL` | Set before launch | A contact email for it | `lib/email/identity.ts` | `SUPPORT_EMAIL`, else no email is shown |
| `PLATFORM_OPERATOR_PHONE` | Optional | A contact phone for it | `lib/email/identity.ts` | No phone is shown |

Unsubscribe links are signed with `BETTER_AUTH_SECRET` and point at `NEXT_PUBLIC_APP_URL` when it is set, otherwise at the `app.` host of `NEXT_PUBLIC_ROOT_DOMAIN`. Changing the secret breaks unsubscribe links in emails already sent, so keep the old links working for at least 30 days before rotating it. A studio's own footer details come from its studio details under Settings, Proposals, not from the environment.

## Website Enquiries

The studio's website posts its enquiry form to `/api/public/enquiry`, and each enquiry becomes a lead. See [reference/enquiry-intake.md](reference/enquiry-intake.md) for the request format.

| Variable | What it is | Without it |
|---|---|---|
| `ENQUIRY_SECRET` | The secret shared with the website, used to sign each enquiry. At least 16 characters; use 32 random bytes, such as `openssl rand -hex 32`. Set the same value on the website | The address answers 404 and no enquiries are taken. This is the default |
| `ENQUIRY_STUDIO_SLUG` | The slug of the studio that receives enquiries, such as `studio-anju` | The only studio is used when exactly one exists (test studios aside). With more than one, the address answers 404 |
| `ENQUIRY_NOTIFY_EMAILS` | Extra addresses, comma separated, that also get the New Enquiry email alongside the studio admins | Only the studio admins are told |

## Card Payments

| Variable | Required | What It Does | Used In | Without It |
|---|---|---|---|---|
| `STRIPE_SECRET_KEY` | Optional | Turns on Pay by Card in the client portal. A test mode key takes no real money | `lib/payments/stripe.ts` | Card payments are off and the button is hidden |
| `STRIPE_WEBHOOK_SECRET` | Needed when card payments are on | Signing secret for the webhook at `/api/webhooks/stripe` | `app/api/webhooks/stripe/route.ts`, `lib/payments/stripe.ts` | Payments are taken but never confirmed here. The settings screen warns |

## Xero

| Variable | Required | What It Does | Used In | Without It |
|---|---|---|---|---|
| `XERO_CLIENT_ID` | Optional | The Xero app's client id | `lib/xero/config.ts` | The Accounting screen says Xero is not set up |
| `XERO_CLIENT_SECRET` | Optional | The Xero app's client secret | `lib/xero/config.ts` | The Accounting screen says Xero is not set up |
| `XERO_WEBHOOK_KEY` | Optional | Checks Xero's webhooks | `app/api/webhooks/xero/route.ts` | Payments show after the daily check or the refresh button, not within minutes |
| `XERO_SCOPES` | Optional | Replaces the list of permissions asked of Xero | `lib/xero/config.ts` | The default list in `lib/xero/config.ts` |

## Supplier Imports

| Variable | Required | What It Does | Used In | Without It |
|---|---|---|---|---|
| `OXYLABS_USERNAME` | Optional | Proxy account for supplier sites that block direct requests | `lib/scraping/supplier-fetch.ts` | Imports go direct, even for suppliers with the proxy switched on |
| `OXYLABS_PASSWORD` | Optional | Proxy account password | `lib/scraping/supplier-fetch.ts` | As above |
| `OXYLABS_ENDPOINT` | Optional | Proxy address | `lib/scraping/supplier-fetch.ts` | A default set in the code |

## Property Listings

| Variable | Required | What It Does | Used In | Without It |
|---|---|---|---|---|
| `DOMAIN_API_KEY` | Optional | API key for Domain's official Developer API (developer.domain.com.au), sent as `X-Api-Key`. A pasted domain.com.au listing link is fetched through `GET /v1/listings/{id}` | `lib/listings/domain-api.ts` | A pasted Domain link points to the Web Clipper or an upload instead. Nothing else changes |

## Seeding

| Variable | What It Does | Used In |
|---|---|---|
| `SEED_ADMIN_EMAILS` | Comma separated email addresses made studio admins by `pnpm db:seed` | `scripts/seed.ts` |

## Test and Local Only

Each of these is ignored when `NODE_ENV` is `production`. That includes Vercel preview deployments, which are production builds.

| Variable | What It Does | Used In |
|---|---|---|
| `AI_MOCK` | Set to `1`: AI tasks return fixed results | `lib/ai/models.ts` |
| `XERO_MOCK` | Set to `1`: a pretend Xero answers instead of the real one | `lib/xero/config.ts` |
| `STRIPE_MOCK` | Set to `1`: a pretend checkout stands in for the payment provider | `lib/payments/stripe.ts` |
| `RATE_LIMITS` | Set to `off`: turns off the app's own request limits | `lib/security/rate-limit.ts` |
| `EMAIL_CAPTURE_FILE` | A file path. Emails are written there instead of sent | `lib/email/index.ts` |
| `SMS_CAPTURE_FILE` | A file path. Texts are written there instead of sent | `lib/sms/index.ts` |
| `MOBILE_SHOTS` | A folder. The device audit saves a picture of every screen there | `e2e/mobile.spec.ts` |

The browser tests set most of these for the server they start. See `playwright.config.ts` and [Testing](operations/testing.md).

## Set by the Platform

Read but never set by hand.

| Variable | Used For | Used In |
|---|---|---|
| `NODE_ENV` | Deciding whether mock switches, capture files and Better Auth rate limits apply | Several files under `lib/`, `next.config.ts` |
| `VERCEL` | Whether to run the bot check | `app/api/auth/[...all]/route.ts` |
| `VERCEL_ENV` | Working out the base address | `lib/auth/index.ts` |
| `VERCEL_URL` | Base address and trusted origin on a deployment | `lib/auth/index.ts` |
| `VERCEL_BRANCH_URL` | Trusted origin for a branch address | `lib/auth/index.ts` |
| `VERCEL_PROJECT_PRODUCTION_URL` | Base address in production, and the address email images load from | `lib/auth/index.ts`, `lib/email/index.ts` |
| `VERCEL_GIT_COMMIT_SHA` | Shown in the footer | `components/shell/app-footer.tsx` |

## Checking This Page

To list every variable the code reads:

```bash
grep -rhoE 'process\.env\.[A-Z0-9_]+' app lib components workflows scripts e2e proxy.ts next.config.ts drizzle.config.ts | sort -u
```

A name that appears there and not on this page means this page is out of date.

## Related

- [Development Guide](DEVELOPMENT.md)
- [Integrations](INTEGRATIONS.md)
- [Deployment and Environments](architecture/deployment.md)
- [Launch Runbook](LAUNCH.md)
