# Server Actions

Every server action in the app, grouped by file. A server action is a function marked `"use server"` that the browser calls directly. It is how every mutation happens. There are no REST endpoints for writes apart from uploads, webhooks and the routes in [Routes](routes.md).

## The Pattern

Every action follows the same steps:

1. Read the session and check permission with `requirePermission(action)` or `requireContext()` from `lib/auth/session.ts`.
2. Parse the input with the zod schema from `lib/validation/`. The form in the browser uses the same schema.
3. Read and write with every query filtered by `ctx.studio.id`.
4. Record an `audit_log` entry where the change matters.
5. Return `{ ok: true, ... }` or `{ ok: false, fieldErrors }` or `{ ok: false, formError }`. Expected problems are returned, not thrown.

After a successful action the client component calls `router.refresh()` to redraw the page with fresh data. The code does not use `revalidatePath` or cache tags.

Because any signed in browser can call any action with any arguments, the checks in steps 1 to 3 are the security boundary. Hiding a button is never enough.

## Actions by File

| Area | File | Permission | Actions | Guide |
|---|---|---|---|---|
| Projects, Rooms and Documents | `app/(app)/projects/actions.ts` | `projects.manage` | `saveProject`, `setStage`, `saveRoom`, `deleteRoom`, `createProjectForImport`, `getUploadPrefix`, `importPastedText`, `registerUpload`, `retryExtraction`, `acceptDraft`, `createProposal`, `saveProposal` | [Guide](../features/projects-and-rooms.md) |
| Inspiration | `app/(app)/projects/inspiration-actions.ts` | `projects.manage` | `previewLink`, `saveLinkImages`, `registerImageUpload`, `addBoard`, `syncBoardNow`, `removeBoard`, `generateConcepts`, `updateItem`, `deleteItem`, `retryAnalysis`, `draftProfile`, `saveProfile` | [Guide](../features/inspiration-and-moodboard.md) |
| Moodboard | `app/(app)/projects/moodboard-actions.ts` | `projects.manage` | `saveMoodboard` | [Guide](../features/inspiration-and-moodboard.md) |
| Site Visits | `app/(app)/projects/visit-actions.ts` | `projects.manage` | `startVisit`, `addVisitNote`, `addVisitMeasurement`, `registerVisitFile`, `retagVisitItem`, `deleteVisitItem`, `finishVisit`, `reopenVisit`, `applyVisitDraft`, `sendPhotoToInspiration` | [Guide](../features/site-visits.md) |
| Room Schemes | `app/(app)/projects/scheme-actions.ts` | `projects.manage` | `proposeRoomSchemes`, `swapPiece`, `setPieceLock`, `repickScheme`, `chooseRoomScheme`, `renderSchemeAgain`, `schemeProgress` | [Guide](../features/room-schemes.md) |
| Selections | `app/(app)/projects/selection-actions.ts` | `projects.manage` | `saveSlot`, `deleteSlot`, `suggestRoomSlots`, `addSuggestedSlots`, `findOptions`, `searchCatalogue`, `addOption`, `chooseOption`, `removeOption`, `previewOptimise`, `applyOptimise` | [Guide](../features/selections-and-budget.md) |
| Floor Plans | `app/(app)/projects/plan-actions.ts` | `projects.manage` | `registerPlanUpload`, `createBlankPlan`, `retryPlanExtraction`, `savePlan`, `deletePlan`, `restorePlanVersion` | [Guide](../features/floor-plans-and-3d.md) |
| Furniture Placement | `app/(app)/projects/layout-actions.ts` | `projects.manage` | `savePlacements` | [Guide](../features/floor-plans-and-3d.md) |
| Renders | `app/(app)/projects/render-actions.ts` | `projects.manage` | `createRender`, `makeNewVersion`, `deleteRender`, `changeOneItem` | [Guide](../features/renders.md) |
| Presentations | `app/(app)/projects/presentation-actions.ts` | `projects.manage` | `createPresentation`, `updatePresentation`, `addSection`, `moveSection`, `removeSection`, `setPublished`, `deletePresentation`, `inviteClient`, `removeClient`, `createShareLink`, `revokeShareLink`, `replyAsStudio` | [Guide](../features/presentations-and-approvals.md) |
| Signatures | `app/(app)/projects/signature-actions.ts` | `projects.manage` | `sendForSignature`, `cancelSignature`, `resendSignature` | [Guide](../features/e-signature.md) |
| Ordering | `app/(app)/projects/order-actions.ts` | `projects.manage` | `startRequest`, `startOrderFromRequest`, `saveRequestEmail`, `sendRequest`, `setLineStatus`, `addPastedReply`, `setRequestClosed`, `deleteDraftRequest`, `updateDeliveryFromReply` | [Guide](../features/ordering.md), [Planning](../features/planning.md) |
| Invoices and Bills | `app/(app)/projects/money-actions.ts` | `projects.manage` | `createInvoice`, `sendInvoiceToXero`, `deleteInvoice`, `createBill`, `sendBillToXero`, `approveBill`, `deleteBill`, `payApprovedBills`, `refreshFromXero` | [Guide](../features/invoices-and-bills.md) |
| Clients | `app/(app)/clients/actions.ts` | `projects.manage` | `saveClient` | [Guide](../features/clients.md) |
| Catalogue | `app/(app)/catalogue/actions.ts` | `suppliers.manage` | `saveProduct`, `saveVariantPrices`, `importCsv` | [Guide](../features/catalogue.md) |
| Catalogue Search | `app/(app)/catalogue/search-actions.ts` | `suppliers.manage`, `projects.manage` | `getQuickView`, `catalogueSuggestions`, `listAddTargets`, `listProjectRooms`, `addToRoom` | [Guide](../features/catalogue.md) |
| Suppliers | `app/(app)/suppliers/actions.ts` | `suppliers.manage` | `saveSupplier`, `addRule`, `removeRule`, `saveCredentials`, `removeCredentials`, `saveScrapeConfig`, `startImport`, `updateSupplierQuick` | [Guide](../features/suppliers.md) |
| Finishes and Samples | `app/(app)/finishes/actions.ts` | `suppliers.manage`, `projects.manage` | `saveFinish`, `deleteFinish`, `addProjectFinish`, `setProjectFinishStatus`, `removeProjectFinish`, `requestSample`, `moveSample`, `setSampleDueBack`, `deleteSample` | [Guide](../features/finishes-and-samples.md) |
| Inbox | `app/(app)/inbox/actions.ts` | Session read with `getContext`. Returns nothing for people without an inbox | `latestInbox`, `markInboxSeen` | [Guide](../features/dashboard-and-inbox.md) |
| Messages | `app/(app)/messages/actions.ts` | Session read with `getContext`. A client must be a member of the project. Sending is rate limited per person | `sendMessage`, `markMessagesRead` | [Guide](../features/messages.md) |
| Command Palette | `app/(app)/palette-actions.ts` | Session read with `getContext`. Results depend on the caller's permissions | `paletteProjectName`, `paletteSearch` | [Guide](../features/ask-ai-and-search.md) |
| Card Payments | `app/(app)/portal/pay-actions.ts` | `requireContext`. The caller must be allowed to see the invoice. Rate limited per person | `startCardPayment` | [Guide](../features/card-payments.md) |
| Support | `app/(app)/help/support/actions.ts` | `support.request` | `submitSupportRequest` | [Guide](../features/help-centre.md) |
| Team | `app/(app)/settings/team/actions.ts` | `studio.manage_team` | `inviteTeamMember`, `resendInvite`, `changeTeamRole`, `removeTeamMember`, `renameMember`, `signOutMemberSession`, `signOutMemberEverywhere`, `removeMemberPasskey` | [Guide](../features/team-branding-and-security.md) |
| Branding | `app/(app)/settings/branding/actions.ts` | `studio.manage_branding` | `saveBranding`, `getBranding` | [Guide](../features/team-branding-and-security.md) |
| Accounting Settings | `app/(app)/settings/accounting/actions.ts` | `studio.manage_accounting` | `saveMapping`, `disconnectXero`, `checkXeroNow`, `saveCardAccount`, `saveFinanceSettings` | [Guide](../features/invoices-and-bills.md) |
| Security | `app/(app)/settings/security/actions.ts` | `requireContext`. Acts only on the caller's own sessions | `signOutMySession` | [Guide](../features/team-branding-and-security.md) |
| Presentation Viewing | `app/present/actions.ts` | No role permission. Each action checks the viewer through `lib/presentations/access.ts`. Opening a link is rate limited by network address | `openShareLink`, `recordOpen`, `addComment`, `decide`, `approveEverything` | [Guide](../features/presentations-and-approvals.md) |
| Live Presenting | `app/present/live/actions.ts` | Presenter actions need the studio team. Joining checks access to the presentation and is rate limited by network address | `startLiveSession`, `setLiveScreen`, `endLiveSession`, `joinLiveSession` | [Guide](../features/live-presenting.md) |
| Signing | `app/sign/actions.ts` | The signing link token or the signed in client's session. Rate limited by network address | `signDocument`, `declineDocument` | [Guide](../features/e-signature.md) |

Where a file lists two permissions, each action in it uses the one that fits. For example `app/(app)/finishes/actions.ts` uses `suppliers.manage` for the library and `projects.manage` for finishes on a project. Read the action to see which.

## What Each File Covers

| File | What Its Actions Do |
|---|---|
| `app/(app)/projects/actions.ts` | Create and edit projects and rooms, move the stage, register uploads, read documents, accept a draft brief, write and save proposals |
| `app/(app)/projects/inspiration-actions.ts` | Link previews, image uploads, Pinterest boards, concept images, analysis retries, style profiles |
| `app/(app)/projects/moodboard-actions.ts` | Save the arranged moodboard |
| `app/(app)/projects/visit-actions.ts` | Capture notes, measurements and files, finish a visit, apply the AI draft |
| `app/(app)/projects/scheme-actions.ts` | Propose schemes, swap and lock pieces, re-pick, choose a scheme, poll progress |
| `app/(app)/projects/selection-actions.ts` | Items and options, AI suggestions, catalogue search, choose an option, preview and apply the best mix |
| `app/(app)/projects/plan-actions.ts` | Upload or create a plan, save, restore a version, delete |
| `app/(app)/projects/layout-actions.ts` | Save where products sit on a plan |
| `app/(app)/projects/render-actions.ts` | Create a render, make a new version, change one item, delete |
| `app/(app)/projects/presentation-actions.ts` | Build and publish presentations, invite clients, make and revoke one time links, reply as the studio |
| `app/(app)/projects/signature-actions.ts` | Send a document for signing, cancel, resend |
| `app/(app)/projects/order-actions.ts` | Start availability checks and purchase orders, edit and send the email, track lines, file a pasted reply |
| `app/(app)/projects/money-actions.ts` | Create invoices and bills, send them to Xero, approve and batch pay bills, refresh from Xero |
| `app/(app)/clients/actions.ts` | Create and edit a client |
| `app/(app)/catalogue/actions.ts` | Save a product, save variant prices, import a CSV price list |
| `app/(app)/catalogue/search-actions.ts` | Quick view, search suggestions, add a product to a room |
| `app/(app)/suppliers/actions.ts` | Save a supplier, discount rules, trade login, import settings, start an import |
| `app/(app)/finishes/actions.ts` | Finishes library, finishes on a project, sample requests |
| `app/(app)/inbox/actions.ts` | Read the latest feed for the bell, mark the inbox seen |
| `app/(app)/messages/actions.ts` | Send a message, mark a thread read. Used by both the client and the studio side |
| `app/(app)/palette-actions.ts` | Search across projects, clients, suppliers and products |
| `app/(app)/portal/pay-actions.ts` | Open a hosted checkout for an invoice |
| `app/(app)/help/support/actions.ts` | Send a support request |
| `app/(app)/settings/team/actions.ts` | Invite, change roles, remove, rename, sign people out, remove a passkey |
| `app/(app)/settings/branding/actions.ts` | Save colours and read branding |
| `app/(app)/settings/accounting/actions.ts` | Xero account mapping, disconnect, check now, card payment account, finance settings |
| `app/(app)/settings/security/actions.ts` | Sign out one of your own sessions |
| `app/present/actions.ts` | Open a one time link, record an open, comment, decide, approve everything |
| `app/present/live/actions.ts` | Start, move, end and join a live session |
| `app/sign/actions.ts` | Sign or decline a document |

## Rate Limited Actions

These actions count requests in the `rate_limits` table through `allowRequest` in `lib/security/rate-limit.ts`.

| Action | Limit | Keyed By |
|---|---|---|
| `openShareLink` | 20 per 10 minutes | Network address |
| `joinLiveSession` | 30 per 10 minutes | Network address |
| `signDocument`, `declineDocument` from an emailed link | 30 per 10 minutes | Network address |
| `sendMessage` | 20 per 10 minutes | Person |
| `startCardPayment` | 10 per 10 minutes | Person |
| Sends to Xero in `money-actions.ts` | 40 per minute | Person |
| `submitSupportRequest` | 5 per hour | Person |

## Related

- [Routes](routes.md)
- [Authorisation](../architecture/authorisation.md)
- [Request Flow](../architecture/request-flow.md)
- [Development Guide](../DEVELOPMENT.md)
