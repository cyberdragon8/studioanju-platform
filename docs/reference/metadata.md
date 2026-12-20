# Page Titles and Metadata

What every page says in the browser tab, to search engines, and in the preview shown when its link is shared. Derived from the `app/` folder. When a page is added, add it here.

## How It Is Put Together

| Piece | Where | What It Does |
|---|---|---|
| Shared values and helpers | `lib/metadata/index.ts` | The site name, description, address, share picture and the helpers `publicPage`, `privateLinkPage`, `projectTitles` and `nameForTitle` |
| Record lookups for titles | `lib/metadata/records.ts` | Cached lookups (`findClient`, `findSupplier`, `findLead` and so on) that a page and its title share, so naming a record in the title costs no second database read |
| Root metadata | `app/layout.tsx` | The address every link is built from, the title template, description, application name, share tags, icons, theme colours and telephone detection |
| Signed-in area | `app/(app)/layout.tsx` | Keeps every page behind sign in out of search engines |
| Project pages | `app/(app)/projects/[projectId]/layout.tsx` | Puts the project's name before each project page's title |
| Favicon | `app/favicon.ico` | 32 and 48 pixel pictures, linked on every page |
| Web app manifest | `app/manifest.ts`, served at `/manifest.webmanifest` | Lets the app be added to a home screen |
| Robots | `app/robots.ts`, served at `/robots.txt` | Opens the public pages to search engines and closes everything else |
| Sitemap | `app/sitemap.ts`, served at `/sitemap.xml` | Lists `/privacy` and `/terms` only |
| Share picture and small icons | `scripts/build-share-image.mjs` | Draws `public/brand/studio-anju-share.png`, `public/brand/studio-anju-icon-192.png` and `app/favicon.ico` |
| Test | `tests/metadata.test.ts` | Fails when a page has no title, and checks the rules on this page |

## Defaults

Every page starts with these, from `app/layout.tsx`. A page changes only what it sets itself.

| Field | Value |
|---|---|
| Address (`metadataBase`) | `https://app.studioanju.com.au` in production, built from `NEXT_PUBLIC_ROOT_DOMAIN`. A Vercel preview uses its own preview address and local development uses `http://localhost:3000`. See `siteUrl` |
| Title template | `%s \| Studio Anju` |
| Default title | `Studio Anju: The Interior Design Studio Platform` |
| Description | Studio Anju is where an interior design studio and its clients work together. Briefs, selections, presentations, approvals, ordering and invoices for every project, in one place. |
| Application name | `Studio Anju` |
| Open Graph | Site name `Studio Anju`, locale `en_AU`, type `website`, the default title and description, and the share picture |
| Twitter | Card `summary_large_image`, the default title and description, and the share picture |
| Share picture | `/brand/studio-anju-share.png`, 1200 by 630, with alt text. The wordmark on the warm dark background with the line The Interior Design Studio Platform |
| Icons | `/favicon.ico`, `/brand/studio-anju-icon.svg`, `/brand/studio-anju-icon-192.png`, `/brand/studio-anju-icon.png` (512), and `/brand/apple-touch-icon.png` (180) for Apple devices |
| Theme colour | `#f4f2ee` in light mode and `#121110` in dark mode, set in the `viewport` export |
| Telephone detection | Off, so phones do not turn order numbers, amounts and measurements into call links. A phone number meant to be tapped must be written as a `tel:` link |
| Manifest | Name and short name `Studio Anju`, start address `/dashboard`, display `standalone`, scope `/`, background and theme colour `#f4f2ee`, icons at 192 and 512 pixels |

"Platform default" in the tables below means the description and share tags above, unchanged.

## Rules

- Titles are in Title Case. Short joining words such as "and", "of" and "to" stay lower case, and acronyms such as GST, BAS, PDF and P&L stay upper case.
- A page writes its own name only. The template adds the studio's name after it.
- A title follows the page's main heading and the last breadcrumb.
- Australian spelling. No dashes, no emoji and no mention of AI in a title or description.
- Everything behind sign in, and every page opened from a private link, is `noindex, nofollow`.
- Share tags never come from a studio's records. A page behind sign in or opened from a private link always shows the platform default in a link preview, so a client's name, an address or an amount cannot appear there. Only the browser tab of a signed-in person names a record.
- A title that names a record falls back to a plain title when the record is missing, the person is signed out, or they may not see it. The lookup uses the same permission as the page.
- Every `page.tsx` must set a title. `tests/metadata.test.ts` fails otherwise. The allow list in that test is empty.

## Public Pages

| Route | Title | Description | Robots | Share Tags |
|---|---|---|---|---|
| `/` | `Studio Anju: The Interior Design Studio Platform (no suffix)` | Platform default | noindex, nofollow | Platform default |
| `/privacy` | `Privacy Policy` | How Studio Anju collects, uses, stores and protects personal information, under the Australian Privacy Principles. | index, follow | Own title and description, own address, platform picture |
| `/sign-in` | `Sign In` | Sign in to Studio Anju with a code sent to your email, or with a passkey. | noindex, nofollow | Own title and description, own address, platform picture |
| `/terms` | `Terms of Use` | The terms for using the Studio Anju platform as a member of our team or as one of our clients. | index, follow | Own title and description, own address, platform picture |

`/` is a holding page. On the app address it redirects to `/dashboard`, and the public site is a separate project at `https://studioanju.com.au`, so it is not indexed here.

## Pages Opened From a Private Link

These use `privateLinkPage`: one fixed title for everyone, no indexing, the platform default share tags, and `referrer: no-referrer` so the address is not passed to other sites.

| Route | Title | Description | Robots | Share Tags |
|---|---|---|---|---|
| `/present/[token]` | `Your Presentation` | Platform default | noindex, nofollow | Platform default |
| `/present/live` | `Follow a Live Presentation` | Platform default | noindex, nofollow | Platform default |
| `/present/live/[sessionId]` | `Live Presentation` | Platform default | noindex, nofollow | Platform default |
| `/present/view/[presentationId]` | `Presentation` | Platform default | noindex, nofollow | Platform default |
| `/sign/[token]` | `A Document to Sign` | Platform default | noindex, nofollow | Platform default |

## Signed-In App

All inherit `noindex, nofollow` from `app/(app)/layout.tsx`.

| Route | Title | Description | Robots | Share Tags |
|---|---|---|---|---|
| `/arriving` | `Arriving` | Platform default | noindex, nofollow | Platform default |
| `/calendar` | `Calendar` | Platform default | noindex, nofollow | Platform default |
| `/catalogue` | `Catalogue` | Platform default | noindex, nofollow | Platform default |
| `/catalogue/[productId]` | `{Product Name}`, or `Product` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/catalogue/add-from-link` | `Add From a Link` | Platform default | noindex, nofollow | Platform default |
| `/catalogue/alerts` | `Price and Stock Alerts` | Platform default | noindex, nofollow | Platform default |
| `/catalogue/favourites` | `Favourites` | Platform default | noindex, nofollow | Platform default |
| `/catalogue/import` | `Import a Price List` | Platform default | noindex, nofollow | Platform default |
| `/catalogue/new` | `Add Product` | Platform default | noindex, nofollow | Platform default |
| `/catalogue/similar` | `Find Similar` | Platform default | noindex, nofollow | Platform default |
| `/catalogue/templates` | `Room Templates` | Platform default | noindex, nofollow | Platform default |
| `/catalogue/templates/[templateId]` | `{Template Name}`, or `Room Template` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/clients` | `Clients` | Platform default | noindex, nofollow | Platform default |
| `/clients/[clientId]` | `{Client Name}`, or `Client` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/clients/new` | `Add Client` | Platform default | noindex, nofollow | Platform default |
| `/dashboard` | `Dashboard` | Platform default | noindex, nofollow | Platform default |
| `/finance` | `Finance` | Platform default | noindex, nofollow | Platform default |
| `/finishes` | `Finishes` | Platform default | noindex, nofollow | Platform default |
| `/finishes/samples` | `Samples` | Platform default | noindex, nofollow | Platform default |
| `/finishes/samples/library` | `Sample Library` | Platform default | noindex, nofollow | Platform default |
| `/help` | `Help Centre` | Platform default | noindex, nofollow | Platform default |
| `/help/[slug]` | `{Article Title}`, or `Help Centre` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/help/support` | `Contact Support` | Platform default | noindex, nofollow | Platform default |
| `/inbox` | `Inbox` | Platform default | noindex, nofollow | Platform default |
| `/inbox/activity` | `Inbox Activity` | Platform default | noindex, nofollow | Platform default |
| `/inbox/email` | `Email` | Platform default | noindex, nofollow | Platform default |
| `/inbox/email/contacts` | `Trade Contacts` | Platform default | noindex, nofollow | Platform default |
| `/leads` | `Leads` | Platform default | noindex, nofollow | Platform default |
| `/leads/[leadId]` | `{Lead Name}`, or `Lead` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/leads/new` | `New Lead` | Platform default | noindex, nofollow | Platform default |
| `/settings` | `Settings` | Platform default | noindex, nofollow | Platform default |
| `/projects` | `Projects` | Platform default | noindex, nofollow | Platform default |
| `/projects/new` | `New Project` | Platform default | noindex, nofollow | Platform default |
| `/proposals/[agreementId]` | `Proposal for {Lead or Project}`, or `Proposal` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/reports` | `Reports` | Platform default | noindex, nofollow | Platform default |
| `/reports/ai-usage` | `Assistant Usage Report` | Platform default | noindex, nofollow | Platform default |
| `/reports/client-decisions` | `Client Decisions Report` | Platform default | noindex, nofollow | Platform default |
| `/reports/products-and-categories` | `Products and Categories Report` | Platform default | noindex, nofollow | Platform default |
| `/reports/projects` | `Projects Report` | Platform default | noindex, nofollow | Platform default |
| `/reports/studio-performance` | `Studio Performance Report` | Platform default | noindex, nofollow | Platform default |
| `/reports/suppliers-and-spend` | `Suppliers and Spend Report` | Platform default | noindex, nofollow | Platform default |
| `/reports/team-workload` | `Team Workload Report` | Platform default | noindex, nofollow | Platform default |
| `/settings/accounting` | `Accounting` | Platform default | noindex, nofollow | Platform default |
| `/settings/branding` | `Studio Branding` | Platform default | noindex, nofollow | Platform default |
| `/catalogue/clipper` | `Web Clipper` | Platform default | noindex, nofollow | Platform default |
| `/settings/email` | `Email Settings` | Platform default | noindex, nofollow | Platform default |
| `/settings/notifications` | `Notifications` | Platform default | noindex, nofollow | Platform default |
| `/settings/proposals` | `Proposal Settings` | Platform default | noindex, nofollow | Platform default |
| `/settings/proposals/preview` | `Preview the Terms` | Platform default | noindex, nofollow | Platform default |
| `/settings/proposals/terms` | `Edit the Terms` | Platform default | noindex, nofollow | Platform default |
| `/settings/security` | `Security` | Platform default | noindex, nofollow | Platform default |
| `/settings/team` | `Team` | Platform default | noindex, nofollow | Platform default |
| `/settings/team/[userId]` | `{Person's Name}`, or `Team Member` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/supplier-payments` | `Supplier Payments` | Platform default | noindex, nofollow | Platform default |
| `/suppliers` | `Suppliers` | Platform default | noindex, nofollow | Platform default |
| `/suppliers/[supplierId]` | `{Supplier Name}`, or `Supplier` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/suppliers/new` | `Add Supplier` | Platform default | noindex, nofollow | Platform default |
| `/time` | `My Time` | Platform default | noindex, nofollow | Platform default |

## Project Pages

The project layout sets a template that puts the project's name and a colon before the page's title, so each page below keeps a plain title in its own file. The project is read once per request through `findProject` and shared with the layout and the page. Moving between tabs changes the tab title because each tab is its own page with its own title.

| Route | Title | Description | Robots | Share Tags |
|---|---|---|---|---|
| `/projects/[projectId]` | `{Project Name}`, or `Project` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/activity` | `{Project Name}: Activity`, or `Activity` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/alerts` | `{Project Name}: Price and Stock Alerts`, or `Price and Stock Alerts` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/calendar` | `{Project Name}: Calendar`, or `Calendar` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/documents` | `{Project Name}: Documents`, or `Documents` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/documents/[documentId]` | `{Project Name}: Review Imported Document`, or `Review Imported Document` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/edit` | `{Project Name}: Edit Project`, or `Edit Project` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/finishes` | `{Project Name}: Finishes`, or `Finishes` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/fit` | `{Project Name}: Fit Check`, or `Fit Check` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/inspiration` | `{Project Name}: Inspiration`, or `Inspiration` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/inspiration/[itemId]` | `{Project Name}: Inspiration Image`, or `Inspiration Image` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/mail` | `{Project Name}: Project Mail`, or `Project Mail` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/meetings` | `{Project Name}: Meeting Notes`, or `Meeting Notes` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/meetings/[meetingId]` | `{Project Name}: Meeting Notes`, or `Meeting Notes` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/messages` | `{Project Name}: Messages`, or `Messages` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/money` | `{Project Name}: Invoices and Bills`, or `Invoices and Bills` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/moodboard` | `{Project Name}: Moodboard`, or `Moodboard` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/orders` | `{Project Name}: Ordering`, or `Ordering` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/orders/[requestId]` | `{Project Name}: Supplier Request`, or `Supplier Request` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/plans` | `{Project Name}: Floor Plans`, or `Floor Plans` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/plans/[planId]` | `{Project Name}: Floor Plan`, or `Floor Plan` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/plans/[planId]/view` | `{Project Name}: 3D View`, or `3D View` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/presentations` | `{Project Name}: Presentations`, or `Presentations` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/presentations/[presentationId]` | `{Project Name}: Presentation`, or `Presentation` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/proposal` | `{Project Name}: Proposal`, or `Proposal` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/receiving` | `{Project Name}: Receiving`, or `Receiving` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/receiving/claims/[claimId]` | `{Project Name}: Claim`, or `Claim` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/renders` | `{Project Name}: Renders`, or `Renders` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/renders/[renderId]` | `{Project Name}: Render`, or `Render` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/rooms` | `{Project Name}: Rooms`, or `Rooms` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/rooms/[roomId]/schemes` | `{Project Name}: Room Schemes`, or `Room Schemes` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/samples` | `{Project Name}: Samples With This Client`, or `Samples With This Client` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/schedule` | `{Project Name}: Selections`, or `Selections` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/schemes/[schemeId]` | `{Project Name}: Scheme`, or `Scheme` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/tasks` | `{Project Name}: Tasks`, or `Tasks` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/time` | `{Project Name}: Time`, or `Time` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/variations` | `{Project Name}: Variations`, or `Variations` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/variations/[variationId]` | `{Project Name}: Variation`, or `Variation` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/variations/new` | `{Project Name}: Raise a Variation`, or `Raise a Variation` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/visit/[visitId]` | `{Project Name}: Site Visit`, or `Site Visit` when there is no record | Platform default | noindex, nofollow | Platform default |
| `/projects/[projectId]/visits` | `{Project Name}: Site Visits`, or `Site Visits` when there is no record | Platform default | noindex, nofollow | Platform default |

## Client Portal

A client's own pages. They sit inside the signed-in area, so they are `noindex, nofollow` too.

| Route | Title | Description | Robots | Share Tags |
|---|---|---|---|---|
| `/messages` | `Messages` | Platform default | noindex, nofollow | Platform default |
| `/portal` | `Home` | Platform default | noindex, nofollow | Platform default |
| `/portal/paid` | `Thank You` | Platform default | noindex, nofollow | Platform default |
| `/portal/signatures/[requestId]` | `Sign a Document` | Platform default | noindex, nofollow | Platform default |

## Not Found, Errors and Loading

| State | File | Title | Notes |
|---|---|---|---|
| Not found | `app/not-found.tsx` | `Page Not Found` | `noindex, nofollow` |
| Error | `app/error.tsx` | `Something Went Wrong` | Error screens cannot export metadata, so the tab is renamed while the screen shows and the page's own title returns after Try Again |
| Error in the app frame | `app/global-error.tsx` | `Something Went Wrong` | Replaces the whole document, so it carries its own `<title>` |
| Loading | `app/(app)/loading.tsx`, `app/(app)/projects/[projectId]/loading.tsx` | The title of the page being loaded | A fixed title shows straight away. A title that names a record arrives with the page's data, and the previous title stays until then |

## Robots and Sitemap

`/robots.txt` allows `/privacy`, `/terms`, `/sign-in` and `/brand/` and disallows everything else. `/sign-in` is allowed so that a crawler can read the `noindex` on the page itself. `/brand/` is allowed so that the share picture and icons can be fetched. `/sitemap.xml` lists `/privacy` and `/terms`.

## Adding a Page

1. Behind sign in: `export const metadata: Metadata = { title: "Page Name" };`. Nothing else is needed.
2. Named after a record: export `generateMetadata` and use `recordTitle` from `lib/metadata/records.ts` with a cached lookup, and have the page read the record through the same lookup.
3. Inside a project: a plain title. The layout adds the project's name.
4. Opened from a private link: `privateLinkPage("Page Name")`. Never build its title from the record.
5. Open to anyone: `publicPage({ title, description, path })`, then add it to `app/robots.ts`, and to `app/sitemap.ts` if it should be listed. Add it to `PUBLIC_PAGES` in the test.
6. Add the page to the table above.
