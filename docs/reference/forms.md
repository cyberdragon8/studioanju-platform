# Forms and Validation

Every form in the app, what checks it, and the rules for each field. Read this before adding a form or a field.

## How a Form Works

1. One zod schema in `lib/validation` (finishes keep theirs in `lib/finishes/validation.ts`) describes the form. The browser form and the server action both use it, so a value is judged the same way in both places.
2. The browser form uses react-hook-form with `zodResolver(schema)` and `mode: "onTouched"`: a field is checked when it is left, and every field again on submit.
3. The form has `noValidate`, so the browser's own bubbles never appear over the inline messages.
4. Fields come from `components/form/field.tsx`. Each shows its message under the field in space that is always reserved, sets `aria-invalid` and points `aria-describedby` at the message.
5. Submit is blocked while any field is wrong and the first wrong field takes the focus.
6. The server action runs `schema.safeParse(input)` again, saves the parsed values (which are the tidied ones) and returns `fieldErrors` that `applyServerErrors` puts back beside the fields.

### Field Components

| Component | Use for | What it sets |
| --- | --- | --- |
| `TextField` | Any single line | `autoComplete="off"` unless given. A 20 character limit for `inputMode` decimal or numeric and 2,000 for links, unless the field gives its own `maxLength` |
| `EmailField` | Every email address | `type="email"`, `inputMode="email"`, no capitals or spelling correction, 254 character limit, `autoComplete="off"` unless given |
| `PhoneField` | Every phone number. `kind="mobile"` for numbers that are sent texts | `type="tel"`, `inputMode="tel"`, 20 character limit. On leaving the field a valid number is tidied to 0412 345 678 |
| `TextAreaField`, `SelectField`, `CheckboxField` | Longer text, choices, ticks | The same label, hint and message layout |
| `SwitchField` | An on or off setting, such as Use This Supplier | Its name with a one line explanation, and the switch on the right. A checkbox with the switch role |

Every field takes `hideLabel`, which keeps the label for screen readers and tests but does not show it. A field whose label is the same as its section title, such as Notes in a Notes section, hides its label this way without being asked, so the page never says the same word twice.

Spacing is set once in `FieldFrame` for every form: about 6px from label to field, then a line kept under the field for its hint or message (hint and character count share it), so fields sit about 20px apart. Grids that hold fields need no extra row gap. Buttons lined up beside a field are moved down by the label row's height, `mt-6`.

`autoComplete` is `off` for details about other people (clients, suppliers, trades), so the browser never offers the designer's own details. It is `email` on the sign in page and `tel` or `email` on the studio's own details and signature.

Long text has no hard `maxLength`. Its schema has a limit with a message, so a long paste is kept and the person is told, where a hard limit would cut it short without saying so.

### Shared Validators

All in `lib/validation/common.ts`, unit tested in `tests/validators.test.ts`.

| Validator | Accepts | Stored as | Message |
| --- | --- | --- | --- |
| `email`, `optionalEmail` | One address such as name@example.com, up to 254 characters | Trimmed, lower case | Enter an email address like name@example.com |
| `auMobile`, `optionalAuMobile` | 0412 345 678, 0412345678, +61 412 345 678, +61412345678, 61 412 345 678, +61 (0) 412 345 678, with spaces, dashes, dots or brackets | `+61412345678` | Enter an Australian mobile like 0412 345 678 |
| `auPhone`, `optionalAuPhone` | A mobile, a landline with its 02, 03, 07 or 08 area code, or a 13, 1300 or 1800 number | `+61...` for mobiles and landlines, the digits for 13, 1300 and 1800 numbers | Enter an Australian phone number with its area code |
| `abn`, `optionalAbn` | 11 digits that pass the Australian Business Register check, with or without spaces | The 11 digits | Enter a valid 11 digit ABN |
| `postcode`, `optionalPostcode` | 4 digits | As typed | Enter a 4 digit postcode |
| `url()`, `optionalUrl()` | A full http or https link, up to 1,000 characters | As typed | Enter a full web link starting with https:// (or the form's own wording) |
| `money()`, `optionalMoney()` | Dollars such as 2500 or 2,500.50. `positive` insists on more than zero | The text. Actions turn it into cents with `parseMoney` | The form's own wording |
| `percent()`, `optionalPercent()` | A number with up to two decimal places between `min` and `max` | The text. Actions turn it into basis points with `percentToBps` | The form's own wording |

The optional kinds also accept an empty field.

Display helpers: `formatAuMobile` and `formatAuPhone` show a stored number as 0412 345 678, 02 9123 4567, 1300 123 456 or 13 12 34. `formatAbn` prints 51 824 753 556. `telHref` builds a `tel:` link. A value that is not Australian, such as one saved before numbers were checked, is shown unchanged.

Anything used for text messages must use `auMobile`. Today that is the Mobile for Texts field when a client is invited.

A list of addresses (mail To, Cc and Bcc) is checked by `addressListError` in `lib/validation/mail.ts`. Each entry is a bare address or `Name <address>`, split by commas or semicolons. The message names the entry that is wrong, for example "sam@example is not an email address like name@example.com". At most 50 addresses in one field.

### Sizes, Layouts and Tidying (Form Layout)

- Every field takes `size`: `xs` 8rem (codes, numbers, percentages, days), `sm` 14rem (phone, ABN, dates, money, postcode), `md` 22rem (names, emails, choices), `lg` 34rem (addresses, web links, long names), `full` 48rem (longer text only). Without `size` a field picks one from its type and unit: email md, phone sm, link lg, number or unit xs, money sm, date sm, choice md, longer text full, anything else md.
- Controls are 40px high (44px on touch screens) with 15px text. Labels are 14px, on one line, cut short with their full words on hover. Hints are one 13px line. Errors are clay with an icon, under the field.
- Every form gets these without changes: a field whose name is an address, link or website is lg; a code, SKU, reference or number is sm. A unit named in brackets at the end of a label, (AUD), (%), (mm), (cm), (m), (kg) or (Days), is shown inside the field ($ before, the rest after) when the field does not set `before` or `after`, and the brackets are then read to screen readers only.
- `FieldPair` sets two short fields side by side in the settings layout, each at its own size, stacked on a phone.
- Every `FormSection` puts its fields in one tight grid: two equal columns from 640px up, 16px between columns and rows, the label 6px above its field, and a hint or message line only when there is one. Short fields (names, emails, phones, numbers, choices) take one column; long ones (`lg`, `full`: addresses, links, freight, notes), switches, ticks and previews take both, so left and right edges line up. A narrow field (`xs`, `sm`) keeps its width, left aligned. Wrap anything else that should take one column in an element with `data-span="1"`.
- `FormPage layout="settings"` (and `rows`): the section title (15px) and one muted line sit in a 12rem column from 1024px up, sections are split by a hairline with 24px either side, and the form is at most 60rem wide. `FieldRows` gives a form without sections the same grid.
- Switches: the switch, then its name and help tip, with the one line explanation under the name.
- Number fields select what they hold when focused, so typing replaces a 0 or a default, and leading zeros are dropped when the field is left.
- The settings kit `SaveBar` shows No Changes or Saved in words and no button until something changes, the same as `FormActions`.
- `FormPage hints="tip"` (or `FieldLayoutProvider`): each hint becomes a question mark beside its label, so the rows of a short form line up.
- `TextField format` tidies a value when the field is left, from `lib/forms/format.ts`: `email` (trimmed, lower case), `money` (commas and two decimals, a typed $ is fine), `url` (adds https://), `abn` (51 824 753 556), `postcode`, `whole`, `percent` (drops %). Fields pick one from their type or unit: email, links, $ amounts, % and day counts. `format="none"` turns it off. The zod schema still checks the result, in the browser on leaving the field and on submit, and again on the server. `tests/form-format.test.ts` checks every form uses zodResolver with its shared schema and shows or sets every field the schema has.

## Page Layout

Full page forms and edit screens share one layout, from `components/form/form-page.tsx`, so they all feel the same.

| Component | What it does |
| --- | --- |
| `FormPage` | Wraps the form (it supplies `FormProvider`, `noValidate` and the accessible name). Ctrl or Cmd with S or Enter saves from anywhere in the form. Escape cancels when nothing has changed and nothing is open. Closing or reloading the tab with unsaved changes asks first, and so does Cancel. `aside` shows a summary beside the form on wide screens. `embedded` is for a form inside a panel that is already a card. `bodyClassName` is for a small form that lays out its own grid |
| `FormSection` | A titled group of fields with a one line description. A card on a page, a ruled group when embedded. Fields sit two across from tablet width up and one across on a phone. `columns={1}` for long text. With `layout="settings"` on `FormPage`, the title and description sit in a left column beside the fields from 1024px up, with a hairline between sections and about 32px around it |
| `Wide` | Gives one field the full width of its section: addresses and long text |
| `FormActions` | The one bar of actions: the form's error and "Unsaved Changes" on the left, Cancel then the primary button on the right. The primary button is named for the thing (Save Project) and shows progress while saving. `sticky` (the default) keeps the bar at the bottom of the screen until the end of the form, with a top border and safe area padding on phones. Fields scroll clear of it when they take the focus. `sticky={false}` for short forms and for pages that hold several forms. `requireChanges` shows no Save until something changes: in its place the bar says No Changes, or Saved with a tick just after a save, never a greyed out button. `back` adds a link out of the form, such as Back to Suppliers, for an edit form with no Cancel. In the settings layout Cancel or the link sits at the left |
| `SaveButton` | The same No Changes or Saved state for a form with its own layout, outside `FormActions`. `blocked` keeps it off while a change cannot be saved yet |
| `FormSummary` | Figures worked out live from the form, shown in `aside` |
| `RowList` | A list kept as one item per line (scope, constraints), edited as rows with Add Item, remove and move up or down. Enter adds the next row. The saved text is unchanged: the items joined by new lines |

Field extras in `components/form/field.tsx`:

- `TextField` takes `before` and `after` to show a unit inside the field: `before="$"` for money, `after="%"`, `after="days"`, `after="mm"`. A field with a unit is sized for a short number. The unit is said once: write it in brackets at the end of the label, such as `label="Trade Discount (%)"` with `after="%"`, and the brackets are read to screen readers only, so people see Trade Discount with % in the box. Never put the unit in the label's words, such as "Days to Pay". `tests/form-labels.test.ts` checks every form for this.
- `DateField` adds Today and Clear under the date.
- `TextAreaField` takes `count` to show how much of the limit is used.

Rules:

1. Group fields into sections with a title and a one line description. Short fields go two across. Long text and addresses take the full width.
2. One action bar, at the end, never repeated. Save and Cancel sit together on the right.
3. Anything that deletes goes in a `DangerZone` (from `components/ui/panel.tsx`) after the form, never beside Save.
4. After a save that stays on the page, call `form.reset(form.getValues())` so the unsaved notice clears and leaving the page no longer asks.
5. Keep labels and button names stable. The e2e specs find fields and buttons by them.
6. Do not give a helper button a name that contains a field's label. Finding the field by its label would find the button as well.

Where the layout is used:

| Screen | Sections | Action bar |
| --- | --- | --- |
| Project, new and edit | Project and Client, Dates, Budget and Pricing, Brief, Scope and Constraints, with an At a Glance summary beside it on wide screens | Sticky |
| Client, new and edit | Contact, Notes | At the end |
| Supplier, new and edit | Supplier, Terms, Contact, Notes, in the settings layout | Sticky, Back to Suppliers or Cancel on the left |
| Lead, new and edit | Who It Is For, The Work | Sticky |
| Product, new and edit | Product, Code and Prices, Size and Finish, Description and Links | Sticky |
| Calendar event | What and When, The Trade, Notes | At the end |
| Variation | Its own line editor and totals | Sticky |
| Proposal settings, one section at a time: Your Studio, Fees, Payment and Delivery, Proposal Types, Sending, Terms | Groups of fields as `FormSection` cards | Sticky, one Save Changes bar for the section |
| Proposal settings, Edit the Terms (two forms), email settings (three), accounting and finance settings (three), fee and hourly rate settings, style profile, support request | Their own field grids | At the end of each form |
| Branding, import settings, trade login, supplier deposit, deposit defaults, trade contact, finish | Their own field grids and buttons | Keyboard saving and the leave warning only |

Not moved onto it yet: the proposal builder (it has its own sticky save bar with the unsaved state, and its form context is shared with the preview and the send panel), Add From a Link review (a picture picker with its own layout), and the small inline and popover forms listed as "Inline" below, where a section and a bar would be heavier than the form.

## Every Form

"RHF" means react-hook-form with the schema, checked on leaving a field and on submit. "Inline" means a small form that keeps its own state and checks with the same schema before anything is sent, with the message beside the field.

### Sign In and Team

| # | Screen | Form | File | Schema | Fields and rules |
| --- | --- | --- | --- | --- | --- |
| 1 | Sign In | Email | `app/(auth)/sign-in/sign-in-form.tsx` | `signInEmailSchema` (auth) | email: `email`, `autoComplete="email"`. RHF |
| 2 | Sign In | Code | same | `signInCodeSchema` (auth) | code: exactly 6 digits. RHF, checked on submit only (see Left Alone) |
| 3 | Settings, Team | Add a Team Member | `app/(app)/settings/team/team-forms.tsx` | `teamInviteSchema` (team) | name: 2 to 120. email: `email`. role: designer or studio admin. RHF |
| 4 | Settings, Team | Role (in the list) | same | `teamRoleSchema` (team) | A select. The server checks the choice |
| 5 | Settings, Team, a person | Name (click to edit) | `app/(app)/settings/team/[userId]/member-forms.tsx` | `memberNameSchema` (team) | 2 to 120. Inline |
| 6 | Settings, Security | Add a Passkey, Rename a Passkey | `components/security/passkey-manager.tsx` | `passkeyNameSchema` (security) | name: 1 to 60. RHF |
| 7 | Settings, Branding | Colours | `app/(app)/settings/branding/branding-form.tsx` | `brandingSchema` (branding) | primaryColor, accentColor: 6 digit hex. RHF, checked as typed so the preview follows |
| 8 | Help, Support | Support Request | `app/(app)/help/support/support-form.tsx` | `supportRequestSchema` (support) | topic: one of four. subject: 5 to 120. message: 20 to 5,000. RHF |

### Clients and Leads

| # | Screen | Form | File | Schema | Fields and rules |
| --- | --- | --- | --- | --- | --- |
| 9 | Clients, New and Edit | Client | `components/clients/client-form.tsx` | `clientSchema` (projects) | name: 2 to 120. email: `optionalEmail`. phone: `optionalAuPhone`. address: up to 300. notes: up to 4,000. RHF |
| 10 | Client, Portal Access | Give Portal Access | `components/clients/portal-access.tsx` | `inviteSchema` (presentations) | name: 2 to 120. email: `email`. phone (Mobile for Texts): `optionalAuMobile`. At least one project ticked. RHF |
| 11 | Leads, New and Edit | Lead | `components/leads/lead-form.tsx` | `leadSchema` (leads) | clientName: 2 to 120. contactName: up to 120. email: `optionalEmail`. phone: `optionalAuPhone`. siteAddress: up to 300. source and proposalType: from the lists. rooms: up to 1,500. budget: `optionalMoney`. notes: up to 6,000. RHF |
| 12 | Leads, New | Paste an Enquiry | same | `enquirySchema` (leads) | text: 30 to 20,000. RHF. A phone number read from the enquiry is tidied and checked with the lead |
| 13 | Lead | Start a Proposal | `components/leads/lead-actions.tsx` | `startAgreementSchema` (proposals) | type: from the list. notes: up to 4,000. RHF |
| 14 | Lead | Mark as Lost | same | `lostSchema` (leads) | reason: from the list. detail: up to 500. RHF |
| 15 | Lead, New Project | Start Project, Signed Lead Picker | `components/leads/lead-actions.tsx`, `components/projects/signed-lead-picker.tsx` | `startProjectSchema` (leads) | Two ticks and a choice of lead. Inline |

### Proposals and Signing

| # | Screen | Form | File | Schema | Fields and rules |
| --- | --- | --- | --- | --- | --- |
| 16 | Proposal Builder | Agreement | `components/proposals/agreement-builder.tsx` | `agreementFormSchema` (proposals) | title: 3 to 160. client.name: 2 to 160. client.email: `optionalEmail`. client.phone: `optionalAuPhone`. fees and budget: `optionalMoney`. depositPercent: `percent` 0 to 100. day counts and rounds: whole numbers in range. hourlyRate: required money. scope sections and clauses: headings 2 to 120, wording limits. RHF |
| 17 | Proposal Builder | Notes for the Redraft | same | inline in `app/(app)/proposals/actions.ts` | notes: up to 4,000. Inline with a `maxLength` |
| 18 | Proposal, Send | Send for Signature | `components/proposals/send-panel.tsx` | `sendAgreementSchema` (proposals) | name: 2 to 120. email: `email`. days: 1 to 60. RHF |
| 19 | Settings, Proposals, Your Studio | Studio details | `components/proposals/settings-sections.tsx` | `studioSectionSchema` (proposals) | legalName: 2 to 200. abn: `optionalAbn`. address: 5 to 300. phone: `optionalAuPhone` (`PhoneField`). email: `optionalEmail` (`EmailField`). website: a web address with or without https://, up to 200. signatories: 2 to 600. RHF |
| 20 | Settings, Proposals, Fees | Fees | same | `feesSectionSchema` (proposals) | feeMethod: per room, share of the budget or fixed, and the amount that method needs. per room fees, fixed and minimum: `optionalMoney`. percent: `optionalPercent`. depositPercent: `percent` 0 to 100. hourlyRate: required money. rounds and day counts: whole numbers in range. RHF |
| 21 | Settings, Proposals, Payment and Delivery, Proposal Types, Sending, Terms | Payment and delivery, Proposal types, Sending, Term choices | same | `paymentSectionSchema`, `typesSectionSchema`, `sendingSectionSchema`, `choicesSchema` (proposals) | Day counts and percentages in range, an interest rate only when interest is charged. Scope and deliverables as lists of points with length limits. Link life and reminder days from fixed lists, message up to 1,500. Four yes or no choices. RHF |
| 22 | Settings, Proposals, Edit the Terms | Opening and payment wording, Terms | `components/proposals/settings-forms.tsx` | `openingWordingSchema`, `clauseLibrarySchema` (proposals) | Wording with length limits. Term headings and wording with length limits, up to 80 terms. RHF |
| 23 | Signing Page (client) | Sign This Document | `components/signatures/sign-form.tsx` | `signSchema` (signatures) | typedName: 2 to 120, `autoComplete="name"`. agreed: must be ticked. drawnSignature: empty or a usable drawing. RHF |
| 24 | Signing Page (client) | Decline to Sign | same | `declineSchema` (signatures) | reason: up to 1,000. RHF |
| 25 | Project, Documents | Send for Signature | `components/signatures/studio-controls.tsx` | `sendForSignatureSchema` (signatures) | recipient: chosen from the project's people. days: 7, 14, 30 or 60. RHF |

### Projects and Rooms

| # | Screen | Form | File | Schema | Fields and rules |
| --- | --- | --- | --- | --- | --- |
| 26 | Projects, New and Edit | Project | `components/projects/project-form.tsx` | `projectSchema` (projects) | name: 2 to 120. siteAddress: up to 300. budget: `optionalMoney`. dates: valid and in order. brief, scope, constraints: up to 10,000. targetMargin: `percent` 0 to 90. sellAdjust: `optionalPercent` up to 300, required unless selling at retail. RHF |
| 27 | Project, Import | Import a Document | `components/projects/import-panel.tsx` | `importTextSchema`, `checkUpload` (projects) | kind: from the list. text: 80 to 200,000. file: PDF, Word or text up to 25 MB. RHF |
| 28 | Project, Import | Review the Draft | `components/projects/draft-review.tsx` | `draftSchema` (projects) | Project fields as above. clientEmail: `optionalEmail`. clientPhone: `optionalAuPhone`. rooms: name 2 to 80, metres 0.1 to 100, budget `optionalMoney`. RHF |
| 29 | Project, Rooms | Room | `components/projects/rooms-manager.tsx` | `roomSchema` (projects) | name: 2 to 80. type: up to 60. length, width, height: metres 0.1 to 100. budget: `optionalMoney`. notes: up to 2,000. RHF |
| 30 | Project, Proposal | Write a Proposal, Proposal Editor | `components/projects/proposal-forms.tsx` | `proposalNotesSchema`, `proposalContentSchema` (projects) | notes: length limit. designFee: `optionalMoney`. title and sections: length limits. RHF |
| 31 | Project | Assigned Designer | `components/projects/workspace/designer-picker.tsx` | inline in `designer-actions.ts` | A select. The server checks the choice |
| 32 | Project, Tasks | Add Task | `components/tasks/task-list.tsx` | `taskSchema` (assistants) | title: 2 to 200. owner: up to 80. dueDate: empty or a valid date. Inline |
| 33 | Project, Meetings | New Meeting | `components/meetings/new-meeting.tsx` | `newMeetingSchema` (assistants) | title: 2 to 120. kind and source: from the lists. notes: up to 60,000. Inline |
| 34 | Project, Meeting | Notes, Summary, Brief Changes, Tasks | `components/meetings/meeting-review.tsx` | `meetingNotesSchema`, `meetingSummarySchema`, `acceptBriefChangeSchema`, `acceptTaskSchema` (assistants) | summary: 1 to 4,000. change text: up to 2,000. task: as Add Task, checked in the browser before it is accepted. Inline |
| 35 | Project, Site Visits | Note, Measurement, Room, Title | `components/site-visits/capture.tsx` | `visitNoteSchema`, `visitMeasurementSchema`, `visitTitleSchema` (site-visits) | note: 1 to 4,000. label: 2 to 80. metres: 0.1 to 100. Inline, made for a phone on site |
| 36 | Project, Site Visit | Review the Visit | `components/site-visits/visit-review.tsx` | `visitDraftFormSchema` (site-visits) | summary: up to 4,000. brief, scope, constraints: up to 10,000. rooms: name 2 to 80, metres 0.1 to 100. RHF |

### Suppliers, Catalogue and Sourcing

| # | Screen | Form | File | Schema | Fields and rules |
| --- | --- | --- | --- | --- | --- |
| 37 | Suppliers, New and Edit | Supplier Details | `components/suppliers/supplier-form.tsx` | `supplierSchema` (catalogue) | name: 2 to 120. website: `optionalUrl`. contactName: up to 120. orderEmail: `optionalEmail`. phone: `optionalAuPhone`. defaultDiscount: `percent` 0 to 95. leadTimeDays: 0 to 365. notes: up to 4,000. RHF |
| 38 | Suppliers | Add Order Emails (several suppliers at once) | `components/suppliers/supplier-list.tsx` | `supplierSchema.shape.orderEmail` | Each address: `optionalEmail`, checked on leaving its field and on Save, with the message under that supplier. Inline |
| 39 | Suppliers | Trade Discount and Lead Time (click to edit) | same | `supplierSchema.shape.defaultDiscount`, `.leadTimeDays` | As the supplier form. Inline, message under the field |
| 40 | Supplier | Import Settings | `components/suppliers/import-settings.tsx` | `scrapeConfigSchema` (catalogue) | startUrls: 1 to 10 full web links, one a line. maxProducts: 1 to 5,000. RHF |
| 41 | Supplier | Trade Login | same | `credentialsSchema` (catalogue) | loginUrl: `optionalUrl`. username and password: required, up to 200. RHF |
| 42 | Supplier | Discount Rules (add and edit) | `components/suppliers/rules-manager.tsx` | `ruleSchema` (catalogue) | matchType: brand or category. matchValue: 1 to 80. discount: `percent` 0 to 95. RHF to add, inline to edit |
| 43 | Catalogue | Product, Variant Prices | `components/catalogue/product-form.tsx` | `productSchema`, `variantPriceSchema` (catalogue) | supplier: required. name: 2 to 200. url, imageUrl: `optionalUrl`. sizes: 1 to 20,000 mm. retail, trade: `optionalMoney`. RHF |
| 44 | Catalogue | Add From a Link, Review Product | `components/clipper/add-from-link.tsx` | `linkSchema`, `clipSchema` (clipper) | url: `url`. Product fields as above. A supplier chosen or a new name of 2 or more. Project and item chosen together. RHF |
| 45 | Catalogue | CSV Import | `components/catalogue/csv-import.tsx` | server checks each row with `productSchema` | A supplier and a file. Inline |
| 46 | Catalogue, Quick View | Add to Room | `components/catalogue/quick-view.tsx` | inline in `search-actions.ts` | Project, room and item chosen. A new item name of 2 to 80. Inline |
| 47 | Catalogue, Web Clipper | Create a Token | `components/clipper/token-manager.tsx` | `tokenNameSchema` (clipper) | name: required, length limit. RHF |
| 48 | Favourites | New Collection | `components/sourcing/favourites-board.tsx` | `collectionSchema` (sourcing) | name: 2 to 60. RHF |
| 49 | Templates | Save as a Template, Template Details | `components/sourcing/save-template.tsx`, `components/sourcing/template-apply.tsx` | `templateSchema` (sourcing) | name: 2 to 80. roomType: up to 40. styleTags: up to 200. description: up to 600. RHF |
| 50 | Templates | Apply Template | `components/sourcing/template-apply.tsx` | `applyTemplateSchema` (sourcing) | A project and a room. Inline |
| 51 | Project, Access Sizes | Access Size | `components/sourcing/access-editor.tsx` | `accessPointSchema` (sourcing) | kind: from the list. label: 2 to 60. sizes in millimetres. notes: up to 500. RHF |
| 52 | Samples | Sample, Check Out a Sample | `components/sourcing/sample-library.tsx` | `librarySampleSchema`, `sampleMoveSchema` (sourcing) | name: 2 to 160. notes: up to 1,000. due back: empty or a date. note: up to 300. RHF |
| 53 | Finishes | Finish Details | `components/finishes/finish-form.tsx` | `finishSchema` (finishes) | name: 2 to 120. colourHex: empty or 6 digit hex. imageUrl: `optionalUrl`. notes: up to 2,000. RHF |
| 54 | Project, Finishes | Add a Finish to the Project | `components/finishes/project-finishes.tsx` | `projectFinishSchema` (finishes) | finish and room: from the lists. location: 2 to 80. RHF |
| 55 | Finishes | Request a Sample | `components/finishes/sample-request-form.tsx` | `sampleRequestSchema` (finishes) | description: 2 to 200. quantity: 1 to 50. due back: empty or a date. notes: up to 1,000. RHF |

### Selections, Moodboards, Renders and Presentations

| # | Screen | Form | File | Schema | Fields and rules |
| --- | --- | --- | --- | --- | --- |
| 56 | Project, Selections | Item | `components/selection/room-items.tsx` | `slotSchema` (selection) | name: 2 to 80. searchTerms: up to 120. quantity: 1 to 200. notes: up to 500. clientPrice: `optionalMoney`. RHF |
| 57 | Project, Selections | Search the Catalogue | same | `catalogueSearchSchema` (selection) | q: 2 to 100. Inline |
| 58 | Project, Selections | Rebalance the Budget | `components/selection/rebalance-panel.tsx` | `rebalanceSchema` (assistants) | targetSaving: required money. minMargin: `optionalPercent` 0 to 90. At least one room. Inline |
| 59 | Project, Inspiration | Add From a Link, Upload, Pinterest Board, Describe a Look | `components/inspiration/add-inspiration.tsx` | `linkSchema`, `boardSchema`, `conceptSchema` (inspiration) | url: a full web link up to 2,000. board: a Pinterest board link. prompt: length limits. count: 1 to 3. RHF. The upload checks the file type and size inline |
| 60 | Project, Inspiration | Image Details, Style Profile | `components/inspiration/item-form.tsx`, `components/inspiration/style-profile-form.tsx` | `itemSchema`, `profileSchema` (inspiration) | note: up to 2,000. palette lines: a hex colour and an optional name. RHF |
| 61 | Project, Schemes | Propose, Repick | `components/schemes/scheme-forms.tsx` | `steerSchema` (schemes) | steer: up to 300. Inline |
| 62 | Project, Plans | Add a Floor Plan, Plan Name | `components/plans/plan-forms.tsx`, `components/plans/plan-editor.tsx` | inline in `plan-actions.ts` | name: 2 to 80. file: checked for type and size. Inline |
| 63 | Project, Renders | Make a Render, Another Version, Change One Item | `components/renders/render-forms.tsx`, `components/renders/capture-view.tsx` | inline in `render-actions.ts` | A room or item chosen. notes: up to 1,000. Inline |
| 64 | Project, Presentations | Presentation Details | `components/presentations/builder.tsx` | `presentationSchema` (presentations) | title: 3 to 120. intro: up to 2,000. RHF |
| 65 | Project, Presentations | Add a Section | same | `sectionSchema` (presentations) | kind: from the list. A room, render, heading and note where the kind needs one. RHF |
| 66 | Project, Presentations | Invite a Client | same | `inviteSchema` (presentations) | name: 2 to 120. email: `email`. phone (Mobile for Texts): `optionalAuMobile`. RHF |
| 67 | Project, Presentations | Make a One Time Link | same | `shareLinkSchema` (presentations) | recipient: 2 to 80. days: 1, 3, 7, 14 or 30. RHF |
| 68 | Presentation (client) | Comment, Approve or Ask for Changes | `components/presentations/deck.tsx` | `commentSchema`, `decisionSchema` (presentations) | body: 1 to 2,000. note: up to 1,000. Inline |
| 69 | Live Presentation | Join With a Code | `app/present/live/join-form.tsx` | `normaliseCode` in `lib/presentations/live.ts` | The code on the designer's screen. Inline |

### Orders, Deliveries and Receiving

| # | Screen | Form | File | Schema | Fields and rules |
| --- | --- | --- | --- | --- | --- |
| 70 | Project, Orders | Stock Check or Order | `components/orders/order-forms.tsx` | `startRequestSchema` (orders) | notes: up to 1,000. Inline |
| 71 | Order | Email to Supplier | same | `requestEmailSchema` (orders) | toEmail: `email`. subject: 3 to 200. body: 20 to 8,000. RHF |
| 72 | Order | Supplier's Answer, Record a Reply | same | `lineStatusSchema`, `pastedReplySchema` (orders) | status: from the list. note: up to 300. reply: 2 to 20,000. Inline |
| 73 | Calendar | Event | `components/deliveries/delivery-forms.tsx` | `eventSchema` (deliveries) | title: 2 to 120. date: required. times: valid and in order. tradeEmail: `optionalEmail`. tradePhone: `optionalAuPhone`. notes: up to 2,000. RHF |
| 74 | Calendar | Email a Booking or Delivery Notice | same | `eventEmailSchema` (deliveries) | toEmail: `email`. message: up to 2,000. RHF |
| 75 | Order | Dates for a Line | same | `lineDatesSchema` (deliveries) | dates: empty or valid. A booked window needs its date and an end after its start. RHF |
| 76 | Order | Supplier Deposit | `components/deliveries/deposit-forms.tsx` | `depositSchema` (deliveries) | depositPercent: 0 to 100, or depositAmount: money. amounts paid: `optionalMoney`, with the date paid. RHF |
| 77 | Order | Order Before Payment | same | `overrideSchema` (deliveries) | reason: 5 to 500. RHF |
| 78 | Settings | Deposit Defaults | same | `deliverySettingsSchema` (deliveries) | Three percentages: `percent` 0 to 100. RHF |
| 79 | Receiving | Receive a Line | `components/deliveries/receiving-forms.tsx` | `receiptSchema` (deliveries) | quantity: 1 or more. receivedOn: required. notes: up to 1,000, required when something is wrong. Up to 8 photos. RHF |
| 80 | Receiving | Claim Email to Supplier, Claim Status | same | `claimEmailSchema`, `claimUpdateSchema` (deliveries) | toEmail: `email`. subject and body: length limits. description: 5 to 1,000. RHF |

### Mail

| # | Screen | Form | File | Schema | Fields and rules |
| --- | --- | --- | --- | --- | --- |
| 81 | Mail | New Email, Reply, AI Draft | `components/mail/composer.tsx` | `composeSchema` (mail) | to: at least one address, each checked. cc, bcc: each address checked. The message names the address that is wrong. subject: 2 to 250. body: 2 to 30,000. Up to 10 files. Inline: this form keeps its own state for suggestions and templates, and checks each field on leaving it and on Send |
| 82 | Mail, Conversation | Internal Note | `components/mail/thread-controls.tsx` | `noteSchema` (mail) | text: 1 to 5,000. Inline |
| 83 | Mail, Trade Contacts | Trade Contact | `components/mail/trade-forms.tsx` | `tradeSchema` (mail) | name: 2 to 120. company: up to 160. tradeType: from the list. email: `optionalEmail`. phone: `optionalAuPhone`. notes: up to 2,000. RHF |
| 84 | Settings, Email | Studio Email Settings | `components/mail/settings-forms.tsx` | `studioMailSchema` (mail) | codePrefix: 1 to 5 letters. fromAddress: `optionalEmail`. replyDomain: empty or a domain. voice: up to 500. RHF |
| 85 | Settings, Email | Signature (yours and the studio's) | same | `signatureSchema` (mail) | name: 1 to 120. title: up to 120. phone: `optionalAuPhone`, shown in emails as 0412 345 678. extra: up to 600. RHF |
| 86 | Settings, Email | Template | same | `templateSchema` (mail) | name: 2 to 120. category: from the list. subject: 2 to 250. body: 2 to 20,000. RHF |
| 87 | Messages (studio and client) | Write a Message | `components/messages/message-thread.tsx` | `messageSchema` (messages) | body: 1 to 4,000. Inline |

### Time, Variations and Money

| # | Screen | Form | File | Schema | Fields and rules |
| --- | --- | --- | --- | --- | --- |
| 88 | Time | Start a Timer | `components/time/time-forms.tsx` | `startTimerSchema` (time) | project: required. category: from the list. note: up to 500. RHF |
| 89 | Time | Time Entry | same | `timeEntrySchema` (time) | project and date: required. duration: hours such as 1.5, 1:30 or 90m. note: up to 500. RHF |
| 90 | Project, Time | Fee Settings | same | `feeSettingsSchema` (time) | designFee: `optionalMoney`. hoursAllowed: a number of hours. hourlyRate: more than zero. revisionRounds: 0 to 20. RHF |
| 91 | Settings | Hourly Rate Settings | same | `studioTimeSettingsSchema` (time) | hourlyRate: more than zero. revisionRounds: 0 to 20. RHF |
| 92 | Project, Time | Record a Revision Round | same | `revisionRoundSchema` (time) | roundDate: required. note: 2 to 200. RHF |
| 93 | Project, Variations | Variation | `components/variations/variation-forms.tsx` | `variationSchema` (variations) | title: 2 to 120. reason: 2 to 2,000. 1 to 40 lines, each with a description of 2 to 300 and the quantity, price or hours its kind needs. RHF |
| 94 | Variation | Record an Approval | same | `decisionNoteSchema` (variations) | note: 2 to 300. RHF |
| 95 | Project, Money | New Invoice | `components/accounting/money-forms.tsx` | `newInvoiceSchema` (accounting) | kind: from the list. percent: 1 to 100, or amount: more than zero. dueDate: required. RHF |
| 96 | Project, Money | Record a Supplier Bill | same | `newBillSchema` (accounting) | purchase order: required. supplierReference: 1 to 100. dates: required and in order. total: more than zero. RHF |
| 97 | Project, Money | Pay Approved Bills | same | server checks the chosen bills | At least one bill ticked. Inline |
| 98 | Settings, Accounting | Accounts and Tax, Card Payments Account | `components/accounting/settings-forms.tsx` | `mappingSchema`, `cardAccountSchema` (accounting) | Choices from Xero, the four accounts and tax rates required. RHF |
| 99 | Settings, Accounting | Finance Settings | same | `financeSettingsSchema` (accounting) | paymentTermsDays: 0 to 120. depositPercent: more than 0, up to 100. financial year month: 1 to 12. RHF |

## Left Alone, and Why

| Form | File | Why |
| --- | --- | --- |
| Sign in code | `app/(auth)/sign-in/sign-in-form.tsx` | Six boxes that submit by themselves when full. Checking on leaving the field would flash a message as someone moves to Use a Different Email. It is checked on submit with its schema |
| Branding colours | `app/(app)/settings/branding/branding-form.tsx` | Checked on every key press, which is stricter than on leaving the field, so the preview follows the colour |
| Catalogue filters, similar product filters, photo match filters | `components/catalogue/filters.tsx`, `components/sourcing/similar-filters.tsx`, `components/sourcing/photo-search.tsx`, `app/(app)/catalogue/similar/page.tsx` | Search and filter forms that put choices in the address. Nothing is saved. The server reads the address with its own schema and ignores anything it cannot use |
| Mail search and filters, calendar filters, receiving room filter, finish library filters | `components/mail/mail-filters.tsx`, `components/deliveries/calendar-view.tsx`, `app/(app)/projects/[projectId]/receiving/page.tsx`, `components/finishes/finish-library.tsx` | The same: selects and ticks that only change what is listed |
| Custom period (finance and reports) | `components/finance/period-switcher.tsx` | Two date pickers sent in the address, read on the server. It keeps the browser's own required check because it is a plain link style form with no script. The finance pages are being changed in parallel |
| Help search and the command palette | `components/shell/command-palette.tsx` | Search as you type. Nothing to get wrong |
| Moodboard text label | `components/moodboard/board-editor.tsx` | Adds text to the board in the browser. The whole board is checked with `moodboardSchema` when it saves |
| Plan editor wall lengths and room names | `components/plans/plan-editor.tsx` | A drawing tool. Values change the drawing as they are typed and the whole plan is checked with `planGeometrySchema` when it saves |
| Thread toolbar, sorting card, link a trade, role, designer and optimise selects | `components/mail/thread-controls.tsx`, `components/mail/trade-forms.tsx`, `components/selection/optimise-panel.tsx` and others | A single select that saves as it changes. The server checks the choice is one it offered |
| Tick lists (pay bills, suggested items, refresh from supplier, download schedule) | `components/accounting/money-forms.tsx`, `components/selection/room-items.tsx`, `components/clipper/refresh-from-supplier.tsx`, `components/selection/download-schedule.tsx` | Ticks only. Each says so inline when nothing is ticked |
| Logo upload, CSV import, plan and inspiration uploads, receipt photos | `app/(app)/settings/branding/logo-upload.tsx` and others | File pickers. Type and size are checked in the browser before upload and again on the server |
| Studio website (proposal settings) | `components/proposals/settings-forms.tsx` | Free text printed at the foot of the PDF, such as example.com.au, so it is not required to be a full link |

Small forms marked "Inline" above keep their own state where react-hook-form would add little: one text box, or a control that saves on blur. Each checks with the shared schema before the server is called and shows the message beside the field with `aria-invalid`.

## Stored Values

- Emails are stored trimmed and lower case.
- Phone numbers are stored as `+61412345678`, or as digits for 13, 1300 and 1800 numbers. Screens, PDFs and email signatures show them with `formatAuPhone`.
- Numbers saved before these checks may be in any layout. They are shown as they are, or tidied when they are Australian. Editing a record with a number that is not Australian asks for it to be fixed before the record saves.
- ABNs are checked with the Australian Business Register's check digits. The studio's ABN is kept the way it is printed, 51 824 753 556.
- Lists and searches match a phone number as stored, as shown, and without its spaces.

## Adding a Form

1. Write the schema in `lib/validation`, using the shared validators for any email, phone, ABN, postcode, link, money or percentage.
2. Build the form with `useForm({ resolver: zodResolver(schema), mode: "onTouched" })` and the field components, inside `FormPage` with `FormSection` and `FormActions` when it is a page or an edit screen (see Page Layout), or `FormProvider` and a `noValidate` form when it is a small inline one.
3. In the server action, `safeParse` with the same schema, return `fieldErrors`, and save `parsed.data`.
4. For a phone field, pass the stored number through `formatAuPhone` in `defaultValues`, and show it with `formatAuPhone` wherever it is displayed.
5. Add a row to this page.
