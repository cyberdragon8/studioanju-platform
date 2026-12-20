# Data Model

Every table in the database, grouped by domain. Each domain has an entity relationship diagram, then one table per entity with its purpose and columns.

This page is generated from the Drizzle schema in `lib/db/schema/` (69 tables at migration 0023). The schema files are the source of truth. When they change, update this page in the same pull request.

## Conventions

| Convention | Detail |
|---|---|
| Tenancy | Every studio owned table carries `studio_id`, a required foreign key to `studios` that cascades on delete. The exceptions are listed in `tests/isolation.test.ts` and under [Multi-Tenancy](architecture/multi-tenancy.md) |
| Keys | Primary keys are UUIDs made by the database. Better Auth tables (`users`, `sessions`, `accounts`, `verifications`, `passkeys`, `rate_limits`) use text ids |
| Money | Whole cents in integer columns ending `_cents`. Prices include GST unless the column name says otherwise |
| Percentages | Basis points in columns ending `_bps`. 2500 means 25 percent |
| Lengths | Whole millimetres in columns ending `_mm` |
| Time | `timestamp with time zone`. Calendar dates such as due dates use `date` |
| Files | Columns ending `_pathname` or `_path` hold a path in the private file store, never a public address |
| Vectors | `vector(1536)` columns hold embeddings for matching by style. They use the Postgres `vector` extension |
| Deletes | Child rows cascade when their parent is deleted. Links to people (`created_by` and similar) are set to null so history survives someone leaving |

In the diagrams, a line label is the foreign key column on the child. The `studio_id` link to `studios` is left out of most diagrams because every table has it. Tables from other domains appear where a relationship crosses into them.

## Domains

| Domain | Tables |
|---|---|
| [Identity and Studios](#identity-and-studios) | `users`, `sessions`, `accounts`, `verifications`, `passkeys`, `studios`, `memberships`, `studio_branding` |
| [Projects](#projects) | `clients`, `projects`, `rooms`, `documents`, `proposals` |
| [Inspiration and Moodboards](#inspiration-and-moodboards) | `pinterest_boards`, `inspiration_items`, `style_profiles`, `moodboard_layouts` |
| [Catalogue](#catalogue) | `suppliers`, `supplier_credentials`, `pricing_rules`, `products`, `product_variants`, `price_snapshots`, `scrape_configs`, `scrape_runs`, `search_embeddings` |
| [Selection](#selection) | `room_slots`, `slot_options` |
| [Schemes](#schemes) | `room_schemes`, `scheme_pieces`, `scheme_piece_options` |
| [Plans and Renders](#plans-and-renders) | `floor_plans`, `plan_versions`, `plan_placements`, `renders` |
| [Presentations and Approvals](#presentations-and-approvals) | `project_members`, `presentations`, `presentation_sections`, `share_links`, `presentation_sessions`, `presentation_events`, `presentation_comments`, `presentation_decisions`, `presentation_live_sessions`, `presentation_live_viewers` |
| [Signatures](#signatures) | `signature_requests`, `signatures` |
| [Ordering](#ordering) | `supplier_requests`, `supplier_request_lines`, `email_messages` |
| [Accounting and Payments](#accounting-and-payments) | `xero_connections`, `xero_links`, `xero_sync_log`, `invoices`, `invoice_lines`, `bills`, `bill_lines`, `payments`, `card_payments` |
| [Finance Settings](#finance-settings) | `studio_finance_settings` |
| [Messages and Inbox](#messages-and-inbox) | `project_messages` |
| [Site Visits](#site-visits) | `site_visits`, `site_visit_items` |
| [Finishes and Samples](#finishes-and-samples) | `finishes`, `project_finishes`, `sample_requests` |
| [Security and Audit](#security-and-audit) | `sign_in_events`, `rate_limits`, `audit_log`, `support_requests` |
| [Planning](#planning) | `planning_settings`, with `project_tasks.milestone` and `room_slots.order_by_shift_days` |

## Identity and Studios

People, their sessions and passkeys, the studios they belong to and each studio's branding. The sign in tables are managed by Better Auth and follow its field names.

Schema: `lib/db/schema/auth.ts`, `lib/db/schema/studio.ts`.

```mermaid
erDiagram
  users ||--o{ sessions : "user_id"
  users ||--o{ accounts : "user_id"
  users ||--o{ passkeys : "user_id"
  studios ||--o{ memberships : "studio_id"
  users ||--o{ memberships : "user_id"
  studios ||--o| studio_branding : "studio_id"
  verifications
```

| Enum | Values |
|---|---|
| `studio_role` | `studio_admin`, `designer`, `client` |

### users

A person who can sign in. Managed by Better Auth. `platform_role` is `super_admin` for platform operators, otherwise empty.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | text | PK |  |
| `name` | text |  |  |
| `email` | text | Unique |  |
| `email_verified` | boolean |  |  |
| `image` | text |  | Optional. |
| `platform_role` | text |  | Optional. "super_admin" for platform operators, otherwise null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### sessions

A signed in session. Managed by Better Auth. Fourteen day life.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | text | PK |  |
| `user_id` | text | FK to `users.id` | On delete: cascade. |
| `token` | text | Unique |  |
| `expires_at` | timestamptz |  |  |
| `ip_address` | text |  | Optional. |
| `user_agent` | text |  | Optional. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### accounts

Better Auth's link between a person and a sign in provider. Present because the library expects it. No passwords or outside providers are in use.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | text | PK |  |
| `user_id` | text | FK to `users.id` | On delete: cascade. |
| `account_id` | text |  |  |
| `provider_id` | text |  |  |
| `access_token` | text |  | Optional. |
| `refresh_token` | text |  | Optional. |
| `id_token` | text |  | Optional. |
| `access_token_expires_at` | timestamptz |  | Optional. |
| `refresh_token_expires_at` | timestamptz |  | Optional. |
| `scope` | text |  | Optional. |
| `password` | text |  | Optional. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### verifications

One time sign in codes, stored hashed, with their expiry.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | text | PK |  |
| `identifier` | text |  |  |
| `value` | text |  |  |
| `expires_at` | timestamptz |  |  |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### passkeys

Passkeys people have added to their account, managed by Better Auth. Only the public half of each key is kept here. The private half never leaves the person's device or password manager.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | text | PK |  |
| `name` | text |  | Optional. |
| `public_key` | text |  |  |
| `user_id` | text | FK to `users.id` | On delete: cascade. |
| `credential_id` | text | Unique |  |
| `counter` | integer |  |  |
| `device_type` | text |  |  |
| `backed_up` | boolean |  |  |
| `transports` | text |  | Optional. |
| `created_at` | timestamptz |  | Optional. |
| `aaguid` | text |  | Optional. |

### studios

A design studio. The tenant. Everything else belongs to one.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `name` | text |  |  |
| `slug` | text | Unique |  |
| `created_at` | timestamptz |  |  |

### memberships

Which studio a person belongs to and their role there. Also holds when they last opened the inbox.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `user_id` | text | FK to `users.id` | On delete: cascade. |
| `role` | studio_role |  |  |
| `inbox_seen_at` | timestamptz |  | Optional. When this person last opened their inbox, so newer items show as new. |
| `created_at` | timestamptz |  |  |

Constraints: unique on (`studio_id`, `user_id`).

### studio_branding

A studio's logos and colours for presentations, proposals, PDFs and emails. One row per studio.

| Column | Type | Key | Notes |
|---|---|---|---|
| `studio_id` | uuid | PK, FK to `studios.id` | On delete: cascade. |
| `logo_url` | text |  | Optional. |
| `logo_on_dark_url` | text |  | Optional. |
| `mark_url` | text |  | Optional. |
| `logo_path` | text |  | Optional. Where an uploaded logo is kept in the private store. Empty for the logos that shipped with the app. |
| `logo_on_dark_path` | text |  | Optional. |
| `primary_color` | text |  |  |
| `accent_color` | text |  |  |
| `updated_at` | timestamptz |  |  |

## Projects

Clients, projects, rooms, uploaded documents and written proposals.

Schema: `lib/db/schema/projects.ts`.

```mermaid
erDiagram
  clients |o--o{ projects : "client_id"
  projects ||--o{ rooms : "project_id"
  projects ||--o{ documents : "project_id"
  projects ||--o{ proposals : "project_id"
```

| Enum | Values |
|---|---|
| `document_kind` | `proposal`, `specification`, `plan`, `photo`, `other` |
| `document_status` | `extracting`, `draft`, `accepted`, `failed`, `stored` |
| `project_stage` | `brief`, `concept`, `selection`, `presentation`, `approved`, `ordering`, `complete` |

### clients

The studio's clients as contact records. A client record is not a login. A client who signs in is a `users` row linked through `project_members`.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `name` | text |  |  |
| `email` | text |  | Optional. |
| `phone` | text |  | Optional. |
| `address` | text |  | Optional. |
| `notes` | text |  | Optional. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### projects

One design job. Holds the brief, budget, pricing policy, dates and the stage.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `client_id` | uuid | FK to `clients.id` | Optional. On delete: set null. |
| `name` | text |  |  |
| `stage` | project_stage |  |  |
| `site_address` | text |  | Optional. |
| `brief` | text |  | Optional. |
| `scope` | text |  | Optional. |
| `constraints` | text |  | Optional. |
| `budget_cents` | integer |  | Optional. Client budget in cents. gstInclusive says whether that figure already includes GST. |
| `gst_inclusive` | boolean |  |  |
| `target_margin_bps` | integer |  | Target studio margin in basis points (2500 = 25%). |
| `sell_policy` | text |  | How the client's price is set: "retail", "markup" (trade cost plus a percentage) or "discount" (retail less a percentage). |
| `sell_adjust_bps` | integer |  |  |
| `start_date` | date |  | Optional. |
| `target_date` | date |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### rooms

A room or space in a project, with optional size and its own budget.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `name` | text |  |  |
| `type` | text |  | Optional. |
| `length_mm` | integer |  | Optional. |
| `width_mm` | integer |  | Optional. |
| `height_mm` | integer |  | Optional. |
| `budget_cents` | integer |  | Optional. |
| `notes` | text |  | Optional. |
| `sort_order` | integer |  |  |
| `created_at` | timestamptz |  |  |

### documents

A file or pasted text attached to a project. A proposal or specification can be read by AI into a draft brief held in `extracted`.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `kind` | document_kind |  |  |
| `filename` | text |  |  |
| `blob_pathname` | text |  | Optional. Pathname in the private file store, or null for pasted text. |
| `content_type` | text |  | Optional. |
| `size_bytes` | integer |  | Optional. |
| `text_content` | text |  | Optional. |
| `extracted` | jsonb |  | Optional. |
| `status` | document_status |  |  |
| `error` | text |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |

### proposals

A client proposal written for a project. Content is a title and a list of headed sections.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `content` | jsonb |  |  |
| `designer_notes` | text |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### project_setups

A Project Setup Wizard draft, saved after each step. Nothing else is made until Create, which fills in `completed_project_id`. The answers are shaped as `SetupData` in `lib/setup/wizard.ts`.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK | Also the base for the ids Create gives its records, so Create is safe to press twice. |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `lead_id` | uuid | FK to `leads.id` | Optional. On delete: set null. |
| `step` | text |  | The step last reached, such as `rooms`. |
| `data` | jsonb |  | The answers so far. |
| `completed_project_id` | uuid | FK to `projects.id` | Empty while a draft. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

## Inspiration and Moodboards

Inspiration images, linked Pinterest boards, style profiles and the arranged moodboard.

Schema: `lib/db/schema/inspiration.ts`, `lib/db/schema/moodboards.ts`.

```mermaid
erDiagram
  projects ||--o{ pinterest_boards : "project_id"
  rooms |o--o{ pinterest_boards : "room_id"
  projects ||--o{ inspiration_items : "project_id"
  rooms |o--o{ inspiration_items : "room_id"
  pinterest_boards |o--o{ inspiration_items : "pinterest_board_id"
  projects ||--o{ style_profiles : "project_id"
  rooms |o--o{ style_profiles : "room_id"
  projects ||--o{ moodboard_layouts : "project_id"
  rooms |o--o{ moodboard_layouts : "room_id"
```

| Enum | Values |
|---|---|
| `analysis_status` | `pending`, `analysed`, `failed` |
| `inspiration_source` | `link`, `upload`, `pinterest`, `generated`, `photo` |

### pinterest_boards

A public Pinterest board linked to a project, re-read daily.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `room_id` | uuid | FK to `rooms.id` | Optional. On delete: set null. |
| `url` | text |  |  |
| `username` | text |  |  |
| `board_slug` | text |  |  |
| `title` | text |  | Optional. |
| `last_synced_at` | timestamptz |  | Optional. |
| `last_sync_error` | text |  | Optional. |
| `created_at` | timestamptz |  |  |

Constraints: unique on (`project_id`, `username`, `board_slug`).

### inspiration_items

One inspiration image: from a link, an upload, a pin, an AI concept or a photo of the room. Holds the AI analysis and a style vector.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `room_id` | uuid | FK to `rooms.id` | Optional. On delete: set null. |
| `source` | inspiration_source |  |  |
| `source_url` | text |  | Optional. Where the image came from: the page, the pin, or null for uploads. |
| `title` | text |  | Optional. |
| `note` | text |  | Optional. |
| `prompt` | text |  | Optional. |
| `blob_pathname` | text |  |  |
| `content_type` | text |  |  |
| `size_bytes` | integer |  | Optional. |
| `pinterest_board_id` | uuid | FK to `pinterest_boards.id` | Optional. On delete: set null. |
| `external_id` | text |  | Optional. Stable id from the source (pin id) so a re-sync never imports the same pin twice. |
| `on_moodboard` | boolean |  |  |
| `status` | analysis_status |  |  |
| `analysis` | jsonb |  | Optional. |
| `embedding` | vector(1536) |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |

Constraints: unique on (`project_id`, `external_id`).

### style_profiles

One profile for the whole project (roomId null) and optionally one per room.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `room_id` | uuid | FK to `rooms.id` | Optional. On delete: cascade. |
| `content` | jsonb |  |  |
| `embedding` | vector(1536) |  | Optional. |
| `updated_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `updated_at` | timestamptz |  |  |

Constraints: unique on (`project_id`, `room_id`).

### moodboard_layouts

An arranged moodboard for a whole project (roomId null) or one room. At most one board per scope.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `room_id` | uuid | FK to `rooms.id` | Optional. On delete: cascade. |
| `name` | text |  |  |
| `aspect` | text |  |  |
| `items` | jsonb |  |  |
| `background` | text |  |  |
| `updated_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

Constraints: unique on (`project_id`, `room_id`).

## Catalogue

Suppliers, their discount rules and trade logins, products and their variants, price history, and website import settings and runs.

Schema: `lib/db/schema/catalogue.ts`.

```mermaid
erDiagram
  suppliers ||--o| supplier_credentials : "supplier_id"
  suppliers ||--o{ pricing_rules : "supplier_id"
  suppliers ||--o{ products : "supplier_id"
  products ||--o{ product_variants : "product_id"
  product_variants ||--o{ price_snapshots : "variant_id"
  suppliers ||--o| scrape_configs : "supplier_id"
  suppliers ||--o{ scrape_runs : "supplier_id"
```

| Enum | Values |
|---|---|
| `pricing_rule_match` | `category`, `brand` |
| `product_source` | `manual`, `csv`, `scrape` |
| `scrape_schedule` | `off`, `daily`, `weekly`, `monthly` |
| `scrape_status` | `queued`, `running`, `succeeded`, `partial`, `failed` |
| `scrape_tier` | `structured`, `html_ai`, `browser` |

### suppliers

A trade supplier, with its default trade discount, lead time and order email.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `name` | text |  |  |
| `website` | text |  | Optional. |
| `contact_name` | text |  | Optional. |
| `order_email` | text |  | Optional. |
| `phone` | text |  | Optional. |
| `account_number` | text |  | Optional. |
| `notes` | text |  | Optional. |
| `default_discount_bps` | integer |  | Trade discount off retail in basis points (4000 = 40% off). Used when no rule or trade price applies. |
| `lead_time_days` | integer |  | Optional. |
| `freight_note` | text |  | Optional. |
| `active` | boolean |  |  |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### supplier_credentials

Trade portal sign in details, encrypted with a key held outside the database.

| Column | Type | Key | Notes |
|---|---|---|---|
| `supplier_id` | uuid | PK, FK to `suppliers.id` | On delete: cascade. |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `login_url` | text |  | Optional. |
| `username_encrypted` | text |  |  |
| `password_encrypted` | text |  |  |
| `updated_at` | timestamptz |  |  |

### pricing_rules

A trade discount for one brand or category of a supplier. Beats the supplier default.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `supplier_id` | uuid | FK to `suppliers.id` | On delete: cascade. |
| `match_type` | pricing_rule_match |  |  |
| `match_value` | text |  | Compared without regard to case. |
| `discount_bps` | integer |  |  |
| `created_at` | timestamptz |  |  |

Constraints: unique on (`supplier_id`, `match_type`, `match_value`).

### products

A product in the studio's catalogue. Holds sizes, the stored picture, the AI description of its look and two vectors used for matching.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `supplier_id` | uuid | FK to `suppliers.id` | On delete: cascade. |
| `external_id` | text |  | The supplier's own id for the product (handle, SKU or page address). Keeps imports from duplicating. |
| `name` | text |  |  |
| `brand` | text |  | Optional. |
| `category` | text |  | Optional. |
| `description` | text |  | Optional. |
| `url` | text |  | Optional. |
| `image_url` | text |  | Optional. |
| `image_blob_pathname` | text |  | Optional. Our own private copy of the product image, so it keeps showing if the supplier moves or blocks it. |
| `image_content_type` | text |  | Optional. |
| `image_checked_at` | timestamptz |  | Optional. When we last tried to copy the image, so one that cannot be fetched is not retried on every run. |
| `size_checked_at` | timestamptz |  | Optional. When the product's own page was last read looking for its sizes, so pages without any are not read on every import. |
| `width_mm` | integer |  | Optional. |
| `depth_mm` | integer |  | Optional. |
| `height_mm` | integer |  | Optional. |
| `materials` | text |  | Optional. |
| `colour` | text |  | Optional. |
| `source` | product_source |  |  |
| `discontinued_at` | timestamptz |  | Optional. Set when a scrape no longer finds the product. Cleared if it comes back. |
| `last_seen_at` | timestamptz |  | Optional. |
| `embedding` | vector(1536) |  | Optional. |
| `product_type` | text |  | Optional. What the product is and looks like, read from its photo by AI during import (lib/catalogue/looks.ts). A product is not proposed for a room until this is done. |
| `placeable` | boolean |  |  |
| `style_tags` | text[] |  | Optional. |
| `look_description` | text |  | Optional. |
| `look_embedding` | vector(1536) |  | Optional. |
| `looked_at` | timestamptz |  | Optional. |
| `search_text` | text |  | Optional. Name, brand, colour, materials, category and look, one per line, for word search. Kept by `refreshProductRollups` (lib/catalogue/rollups.ts). |
| `sku_text` | text |  | Optional. Every option's product code, one per line. Kept by `refreshProductRollups`. |
| `min_retail_cents` | integer |  | Optional. Lowest retail price across the options. Kept by `refreshProductRollups`. |
| `max_retail_cents` | integer |  | Optional. Highest retail price across the options. |
| `min_trade_cents` | integer |  | Optional. Lowest trade price across the options. |
| `variant_count` | integer |  | How many options the product has. |
| `variants_updated_at` | timestamptz |  | Optional. When any option last changed. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

Constraints: unique on (`supplier_id`, `external_id`). Indexes for search: trigram on `search_text`, `sku_text`, `name` and `look_description`, and a vector index (HNSW, cosine) on `look_embedding`.

### search_embeddings

The vector for a search's words, so the same words are never sent to the embedding model twice, on any server. Shared by every studio; it holds only the normalised words and their vector.

| Column | Type | Key | Notes |
|---|---|---|---|
| `model` | text | Primary key, with `query` | The embedding model the vector came from. |
| `query` | text | Primary key, with `model` | Lower case, single spaced, trimmed. |
| `embedding` | vector(1536) |  |  |
| `created_at` | timestamptz |  |  |

### product_variants

A buyable form of a product, such as a size and colour. Prices live here.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `product_id` | uuid | FK to `products.id` | On delete: cascade. |
| `external_id` | text |  |  |
| `sku` | text |  | Optional. |
| `name` | text |  | Option name such as "3 Seater / Oatmeal". "Standard" when the product has one form. |
| `retail_cents` | integer |  | Optional. Retail price including GST, in cents. |
| `trade_cents` | integer |  | Optional. A trade price given by the supplier, including GST. When set it wins over discount rules. |
| `available` | boolean |  |  |
| `updated_at` | timestamptz |  |  |

Constraints: unique on (`product_id`, `external_id`).

### price_snapshots

Price history. One row each time a variant's retail or trade price is first seen or changes.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `variant_id` | uuid | FK to `product_variants.id` | On delete: cascade. |
| `retail_cents` | integer |  | Optional. |
| `trade_cents` | integer |  | Optional. |
| `source` | product_source |  |  |
| `captured_at` | timestamptz |  |  |

### scrape_configs

How and when a supplier's website is imported. One row per supplier.

| Column | Type | Key | Notes |
|---|---|---|---|
| `supplier_id` | uuid | PK, FK to `suppliers.id` | On delete: cascade. |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `tier` | scrape_tier |  |  |
| `start_urls` | jsonb |  | Pages to start from: the shop home page, a collection page or a sitemap. |
| `schedule` | scrape_schedule |  |  |
| `use_proxy` | boolean |  | Route requests through the Oxylabs proxy. Paid by usage, so off unless a site blocks direct requests. |
| `max_products` | integer |  |  |
| `next_run_at` | timestamptz |  | Optional. |
| `updated_at` | timestamptz |  |  |

### scrape_runs

One import run for a supplier, with counts and a log.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `supplier_id` | uuid | FK to `suppliers.id` | On delete: cascade. |
| `status` | scrape_status |  |  |
| `trigger` | text |  |  |
| `started_at` | timestamptz |  |  |
| `finished_at` | timestamptz |  | Optional. |
| `pages_fetched` | integer |  |  |
| `products_seen` | integer |  |  |
| `products_new` | integer |  |  |
| `prices_changed` | integer |  |  |
| `discontinued` | integer |  |  |
| `proxy_requests` | integer |  |  |
| `log` | jsonb |  |  |
| `error` | text |  | Optional. |

## Selection

What each room needs and the products being considered. This is the FF&E schedule (furniture, fixtures and equipment).

Schema: `lib/db/schema/selection.ts`.

```mermaid
erDiagram
  projects ||--o{ room_slots : "project_id"
  rooms ||--o{ room_slots : "room_id"
  room_slots ||--o{ slot_options : "slot_id"
  product_variants ||--o{ slot_options : "variant_id"
```

### room_slots

A slot is one thing a room needs, such as "Sofa" or "Pendant Light". Options are the products being considered for it.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `room_id` | uuid | FK to `rooms.id` | On delete: cascade. |
| `name` | text |  |  |
| `search_terms` | text |  | Optional. Extra words used when searching the catalogue, for example "3 seater linen". |
| `quantity` | integer |  |  |
| `sell_override_cents` | integer |  | Optional. An exact client price for one of this item, including GST. Overrides the project's pricing when set. |
| `notes` | text |  | Optional. |
| `sort_order` | integer |  |  |
| `order_by_shift_days` | integer |  | Default 0. Days a late client approval has moved the item's order by date later. Each move is in `audit_log` as `planning.approval_late`. |
| `created_at` | timestamptz |  |  |

### slot_options

A product being considered for a slot. At most one per slot is selected.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `slot_id` | uuid | FK to `room_slots.id` | On delete: cascade. |
| `variant_id` | uuid | FK to `product_variants.id` | On delete: cascade. |
| `fit_score` | integer |  | How well the product suits the room's style, 0 to 100. |
| `reason` | text |  | Optional. |
| `source` | text |  |  |
| `selected` | boolean |  | At most one option per slot is selected. A locked selection is left alone by the optimiser. |
| `locked` | boolean |  |  |
| `created_at` | timestamptz |  |  |

Constraints: unique on (`slot_id`, `variant_id`).

## Schemes

AI proposed room schemes. Choosing a scheme copies its pieces into `room_slots` and `slot_options`.

Schema: `lib/db/schema/schemes.ts`.

```mermaid
erDiagram
  rooms ||--o{ room_schemes : "room_id"
  room_schemes ||--o{ scheme_pieces : "scheme_id"
  product_variants |o--o{ scheme_pieces : "variant_id"
  scheme_pieces ||--o{ scheme_piece_options : "piece_id"
  product_variants ||--o{ scheme_piece_options : "variant_id"
```

| Enum | Values |
|---|---|
| `scheme_status` | `proposing`, `ready`, `failed`, `chosen`, `set_aside` |

### room_schemes

One proposed scheme for a room. Three are proposed together as a batch.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `room_id` | uuid | FK to `rooms.id` | On delete: cascade. |
| `batch_id` | uuid |  | The schemes proposed together share a batch, so they are shown side by side. |
| `position` | integer |  | Which of the batch this is, 0 to 2, so each keeps its place while it is being made. |
| `name` | text |  |  |
| `description` | text |  | Optional. |
| `palette` | jsonb |  |  |
| `materials` | text[] |  |  |
| `look_for` | text |  | Optional. The AI's description of what the pieces should look like. Used to search the catalogue by look. |
| `direction` | text |  | Optional. What the designer asked for when proposing or re-picking, such as "warmer timber". |
| `status` | scheme_status |  |  |
| `error` | text |  | Optional. |
| `progress` | text |  | Optional. Where the work is up to while proposing, such as "Choosing the sofa", shown live on the page. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |

### scheme_pieces

One piece of furniture in a scheme and the product picked for it.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `scheme_id` | uuid | FK to `room_schemes.id` | On delete: cascade. |
| `name` | text |  |  |
| `product_type` | text |  |  |
| `quantity` | integer |  |  |
| `variant_id` | uuid | FK to `product_variants.id` | Optional. On delete: set null. The product chosen for this piece. Empty when nothing in the catalogue suits it. |
| `locked` | boolean |  |  |
| `reason` | text |  | Optional. |
| `sort_order` | integer |  |  |

### scheme_piece_options

The other products the AI shortlisted for a piece, offered as swaps.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `piece_id` | uuid | FK to `scheme_pieces.id` | On delete: cascade. |
| `variant_id` | uuid | FK to `product_variants.id` | On delete: cascade. |
| `fit_score` | integer |  |  |
| `reason` | text |  | Optional. |

Constraints: unique on (`piece_id`, `variant_id`).

## Plans and Renders

Floor plans with their saved versions, furniture placed on a plan, and AI renders.

Schema: `lib/db/schema/plans.ts`, `lib/db/schema/layouts.ts`, `lib/db/schema/renders.ts`.

```mermaid
erDiagram
  projects ||--o{ floor_plans : "project_id"
  floor_plans ||--o{ plan_versions : "plan_id"
  floor_plans ||--o{ plan_placements : "plan_id"
  rooms |o--o{ plan_placements : "room_id"
  slot_options |o--o{ plan_placements : "slot_option_id"
  product_variants ||--o{ plan_placements : "variant_id"
  projects ||--o{ renders : "project_id"
  rooms ||--o{ renders : "room_id"
  room_schemes |o--o{ renders : "scheme_id"
  renders ||--o| render_checks : "render_id"
```

| Enum | Values |
|---|---|
| `plan_status` | `extracting`, `draft`, `ready`, `failed` |
| `render_base` | `photo`, `view`, `none` |
| `render_status` | `generating`, `ready`, `failed` |

### floor_plans

A floor plan: uploaded and redrawn by AI, or drawn by hand. The drawing is the `geometry` JSON.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `name` | text |  |  |
| `source_pathname` | text |  | Optional. The uploaded plan in the private store. Null for a plan drawn from scratch. |
| `source_content_type` | text |  | Optional. |
| `source_size_bytes` | integer |  | Optional. |
| `status` | plan_status |  |  |
| `geometry` | jsonb |  |  |
| `scale_confirmed` | text |  | False when the plan had no printed dimensions, so the size is a guess until the designer sets the scale. |
| `error` | text |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### plan_versions

Every save is kept so an earlier version can be recovered.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `plan_id` | uuid | FK to `floor_plans.id` | On delete: cascade. |
| `geometry` | jsonb |  |  |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |

### plan_placements

A product placed on a floor plan by the designer. Positions are the centre of the piece in plan millimetres, and rotation is in whole degrees clockwise. The size always comes from the product, so it is never stored here.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `plan_id` | uuid | FK to `floor_plans.id` | On delete: cascade. |
| `room_id` | uuid | FK to `rooms.id` | Optional. On delete: set null. |
| `slot_option_id` | uuid | FK to `slot_options.id` | Optional. On delete: set null. The selection it came from. Kept when the option is removed, since the product itself is still known. |
| `variant_id` | uuid | FK to `product_variants.id` | On delete: cascade. |
| `x` | integer |  |  |
| `y` | integer |  |  |
| `rotation` | integer |  |  |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### renders

An AI picture of a room. Records the starting image, the prompt, the model and which product images were sent.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `room_id` | uuid | FK to `rooms.id` | On delete: cascade. |
| `scheme_id` | uuid | FK to `room_schemes.id` | Optional. On delete: cascade. Set when the render shows a proposed scheme rather than the room's chosen selections. |
| `base_kind` | render_base |  |  |
| `base_pathname` | text |  | Optional. The starting image in the private store. Kept with the render so before and after can be compared. |
| `base_content_type` | text |  | Optional. |
| `notes` | text |  | Optional. |
| `prompt` | text |  | Optional. Exactly what the model was asked, and which product images were sent, for the record. |
| `model` | text |  | Optional. |
| `references` | jsonb |  |  |
| `result_pathname` | text |  | Optional. |
| `result_content_type` | text |  | Optional. |
| `status` | render_status |  |  |
| `error` | text |  | Optional. |
| `edit_of_pathname` | text |  | Optional. For a change to one item: the finished render being changed, and which item. |
| `edit_of_content_type` | text |  | Optional. |
| `edit_slot_id` | uuid |  | Optional. The room item or scheme piece being redrawn. Null with `edit_of_pathname` set means the extras the product check found are being taken out, as listed in `notes`. |
| `parent_id` | uuid |  | Optional. The render this one is a new version of, if any. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |

`references` holds one entry per piece the picture should show: label, product name, supplier, product option, whether its picture was sent, and from 20 December 2026 the quantity.

### render_checks

The product check made after each render: a vision model compares the picture with every product's own photo and lists anything extra. One row per render. Added by migration `0036_render_checks`. Until it is run, the app reads nothing from it and skips writing to it.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `render_id` | uuid | FK to `renders.id` | Unique. On delete: cascade. |
| `status` | text |  | `checking`, `ready` or `failed`. |
| `result` | jsonb |  | Optional. Per piece: label, product name, option, matches (true, false or null when not checked) and a short reason. Extras: what and how many. |
| `model` | text |  | Optional. |
| `cost_usd` | numeric(10,4) |  | Optional. What the check cost, as the AI Gateway reported it. |
| `error` | text |  | Optional. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

## Presentations and Approvals

Client access to projects, presentations and their sections, one time links, comments, decisions and live presenting.

Schema: `lib/db/schema/presentations.ts`.

```mermaid
erDiagram
  projects ||--o{ project_members : "project_id"
  users ||--o{ project_members : "user_id"
  users |o--o{ project_members : "invited_by"
  projects ||--o{ presentations : "project_id"
  users |o--o{ presentations : "created_by"
  presentations ||--o{ presentation_sections : "presentation_id"
  presentations ||--o{ share_links : "presentation_id"
  users |o--o{ share_links : "created_by"
  share_links ||--o{ presentation_sessions : "share_link_id"
  presentations ||--o{ presentation_sessions : "presentation_id"
  presentations ||--o{ presentation_live_sessions : "presentation_id"
  users |o--o{ presentation_live_sessions : "started_by"
  presentation_live_sessions ||--o{ presentation_live_viewers : "session_id"
```

```mermaid
erDiagram
  presentations ||--o{ presentation_sections : "presentation_id"
  presentations ||--o{ share_links : "presentation_id"
  presentations ||--o{ presentation_events : "presentation_id"
  share_links |o--o{ presentation_events : "share_link_id"
  presentations ||--o{ presentation_comments : "presentation_id"
  presentation_sections ||--o{ presentation_comments : "section_id"
  share_links |o--o{ presentation_comments : "share_link_id"
  presentations ||--o{ presentation_decisions : "presentation_id"
  presentation_sections ||--o{ presentation_decisions : "section_id"
  room_slots |o--o{ presentation_decisions : "slot_id"
  share_links |o--o{ presentation_decisions : "share_link_id"
```

| Enum | Values |
|---|---|
| `decision_kind` | `approved`, `declined` |
| `presentation_status` | `draft`, `published` |
| `section_kind` | `note`, `moodboard`, `render`, `items` |

### project_members

Clients are invited to individual projects. A client sees only the projects listed here.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `user_id` | text | FK to `users.id` | On delete: cascade. |
| `phone` | text |  | Optional. |
| `invited_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |

Constraints: unique on (`project_id`, `user_id`).

### presentations

A client presentation built from a project. Draft until published.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `title` | text |  |  |
| `intro` | text |  | Optional. |
| `status` | presentation_status |  |  |
| `published_at` | timestamptz |  | Optional. |
| `reminder_sent_at` | timestamptz |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### presentation_sections

One screen of a presentation: a note, the moodboard, a render or a room's items.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `presentation_id` | uuid | FK to `presentations.id` | On delete: cascade. |
| `kind` | section_kind |  |  |
| `title` | text |  |  |
| `body` | text |  | Optional. |
| `room_id` | uuid | FK to `rooms.id` | Optional. On delete: cascade. |
| `render_id` | uuid | FK to `renders.id` | Optional. On delete: cascade. |
| `sort_order` | integer |  |  |

### share_links

A link that opens a presentation once, without an account. Only a hash of the token is stored.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `presentation_id` | uuid | FK to `presentations.id` | On delete: cascade. |
| `token_hash` | text | Unique |  |
| `recipient` | text |  | Who the link was made for. Shown beside their comments and decisions. |
| `expires_at` | timestamptz |  |  |
| `used_at` | timestamptz |  | Optional. |
| `revoked_at` | timestamptz |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |

### presentation_sessions

The viewing session a one time link is exchanged for. It can open one presentation and nothing else.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `share_link_id` | uuid | FK to `share_links.id` | On delete: cascade. |
| `presentation_id` | uuid | FK to `presentations.id` | On delete: cascade. |
| `session_hash` | text | Unique |  |
| `expires_at` | timestamptz |  |  |
| `created_at` | timestamptz |  |  |

### presentation_events

What viewers did: opened, commented, approved, declined. Feeds notices and activity.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `presentation_id` | uuid | FK to `presentations.id` | On delete: cascade. |
| `kind` | text |  | opened, commented, approved, declined |
| `viewer_name` | text |  |  |
| `user_id` | text | FK to `users.id` | Optional. On delete: set null. |
| `share_link_id` | uuid | FK to `share_links.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |

### presentation_comments

A comment on a section, from a client or the studio.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `presentation_id` | uuid | FK to `presentations.id` | On delete: cascade. |
| `section_id` | uuid | FK to `presentation_sections.id` | On delete: cascade. |
| `author_name` | text |  |  |
| `from_studio` | text |  | True when written by the studio rather than the client. |
| `user_id` | text | FK to `users.id` | Optional. On delete: set null. |
| `share_link_id` | uuid | FK to `share_links.id` | Optional. On delete: set null. |
| `body` | text |  |  |
| `created_at` | timestamptz |  |  |

### presentation_decisions

A client's decision on a section, or on one item within an items section. Every decision is kept. The current decision for a target is the most recent one.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `presentation_id` | uuid | FK to `presentations.id` | On delete: cascade. |
| `section_id` | uuid | FK to `presentation_sections.id` | On delete: cascade. |
| `slot_id` | uuid | FK to `room_slots.id` | Optional. On delete: cascade. |
| `decision` | decision_kind |  |  |
| `note` | text |  | Optional. |
| `decided_by_name` | text |  |  |
| `variant_id` | uuid |  | Optional. What the client was shown when they decided, so a later swap or price change can be flagged. |
| `product_name` | text |  | Optional. |
| `client_price_cents` | integer |  | Optional. |
| `user_id` | text | FK to `users.id` | Optional. On delete: set null. |
| `share_link_id` | uuid | FK to `share_links.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |

### presentation_live_sessions

A designer presenting in the studio while clients follow on their own phones. The designer's screen is stored here and followers poll for it. A session is live until endedAt is set, and the join code is unique among live sessions only, so codes can be reused once a session ends.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `presentation_id` | uuid | FK to `presentations.id` | On delete: cascade. |
| `code` | text |  |  |
| `screen` | integer |  | The screen the presenter is on, counted from 0 (the opening screen). |
| `started_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `started_at` | timestamptz |  |  |
| `ended_at` | timestamptz |  | Optional. |
| `updated_at` | timestamptz |  |  |

Constraints: unique index on (`code`).

### presentation_live_viewers

Who is following a live session, kept fresh by each follower's polling. One row per person per session: a signed in client by user id, a one time link visitor by link id.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `session_id` | uuid | FK to `presentation_live_sessions.id` | On delete: cascade. |
| `viewer_key` | text |  |  |
| `name` | text |  |  |
| `joined_at` | timestamptz |  |  |
| `last_seen_at` | timestamptz |  |  |

Constraints: unique on (`session_id`, `viewer_key`).

## Signatures

Documents sent for signing and the signature evidence.

Schema: `lib/db/schema/signatures.ts`.

```mermaid
erDiagram
  projects ||--o{ signature_requests : "project_id"
  users |o--o{ signature_requests : "sent_by"
  signature_requests ||--o{ signatures : "request_id"
  users |o--o{ signatures : "signer_user_id"
```

### signature_requests

A document the studio has sent a client to sign: a proposal, or the final selections in a presentation.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `kind` | text |  | proposal or presentation. targetId is the proposal or presentation id. |
| `target_id` | uuid |  |  |
| `title` | text |  |  |
| `document_hash` | text |  | SHA-256 of the canonical form of the snapshot below. |
| `snapshot` | jsonb |  |  |
| `status` | text |  | sent, signed, declined or cancelled. A sent request past expiresAt is shown as expired. |
| `recipient_name` | text |  | Who it was sent to. The private link in the email signs as this person. |
| `recipient_email` | text |  |  |
| `token_hash` | text | Unique | Optional. Only a hash of the link's token is kept. Cleared when the request is cancelled. |
| `decline_reason` | text |  | Optional. |
| `responded_at` | timestamptz |  | Optional. |
| `sent_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `sent_at` | timestamptz |  |  |
| `expires_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### signatures

The signature itself, with the evidence of who signed and from where. One per request.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `request_id` | uuid | FK to `signature_requests.id` | On delete: cascade. |
| `signer_user_id` | text | FK to `users.id` | Optional. On delete: set null. Set when a signed-in client signed. Empty when signed from the emailed link. |
| `signer_name` | text |  |  |
| `signer_email` | text |  |  |
| `typed_name` | text |  |  |
| `drawn_signature` | text |  | Optional. An optional drawn signature as a PNG data URL, size limited. |
| `agreed_text` | text |  | The exact words the signer agreed to. |
| `ip_address` | text |  |  |
| `user_agent` | text |  |  |
| `signed_at` | timestamptz |  |  |

Constraints: unique index on (`request_id`).

## Ordering

Availability checks and purchase orders sent to suppliers, their lines, and the email thread.

Schema: `lib/db/schema/orders.ts`.

```mermaid
erDiagram
  projects ||--o{ supplier_requests : "project_id"
  suppliers ||--o{ supplier_requests : "supplier_id"
  supplier_requests ||--o{ supplier_request_lines : "request_id"
  room_slots |o--o{ supplier_request_lines : "slot_id"
  supplier_requests ||--o{ email_messages : "request_id"
```

| Enum | Values |
|---|---|
| `line_status` | `requested`, `available`, `backordered`, `unavailable`, `ordered`, `delivered` |
| `request_kind` | `availability`, `order` |
| `request_status` | `draft`, `sent`, `replied`, `closed` |

### supplier_requests

An email to a supplier: an availability check or a purchase order.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `supplier_id` | uuid | FK to `suppliers.id` | On delete: cascade. |
| `kind` | request_kind |  |  |
| `status` | request_status |  |  |
| `po_number` | text |  | Optional. Purchase order number, for orders only. Unique within a studio. |
| `subject` | text |  |  |
| `body` | text |  |  |
| `to_email` | text |  | Optional. |
| `reply_token` | text | Unique | Part of the reply address, so a supplier's reply can be matched back to this request. |
| `sent_at` | timestamptz |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### supplier_request_lines

A copy of each item as it was when the request was written, so later changes to the project do not rewrite history.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `request_id` | uuid | FK to `supplier_requests.id` | On delete: cascade. |
| `slot_id` | uuid | FK to `room_slots.id` | Optional. On delete: set null. |
| `room_name` | text |  |  |
| `item_name` | text |  |  |
| `product_name` | text |  |  |
| `sku` | text |  | Optional. |
| `quantity` | integer |  |  |
| `unit_cost_cents` | integer |  | Optional. What the studio expects to pay for one, including GST, at the time of the request. |
| `status` | line_status |  |  |
| `note` | text |  | Optional. |

### email_messages

Emails sent and received on a supplier request.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `request_id` | uuid | FK to `supplier_requests.id` | On delete: cascade. |
| `direction` | text |  |  |
| `from_address` | text |  |  |
| `to_address` | text |  |  |
| `subject` | text |  |  |
| `body_text` | text |  |  |
| `provider_id` | text | Unique | Optional. The mail provider's id for the message, used to ignore a delivery that arrives twice. |
| `created_at` | timestamptz |  |  |

## Accounting and Payments

The Xero connection, client invoices, supplier bills, payments reported by Xero and card payments.

Schema: `lib/db/schema/accounting.ts`, `lib/db/schema/card-payments.ts`.

```mermaid
erDiagram
  projects ||--o{ invoices : "project_id"
  clients ||--o{ invoices : "client_id"
  invoices ||--o{ invoice_lines : "invoice_id"
  projects ||--o{ bills : "project_id"
  suppliers ||--o{ bills : "supplier_id"
  supplier_requests |o--o{ bills : "request_id"
  bills ||--o{ bill_lines : "bill_id"
  invoices |o--o{ payments : "invoice_id"
  bills |o--o{ payments : "bill_id"
  invoices ||--o{ card_payments : "invoice_id"
  xero_connections
  xero_links
  xero_sync_log
```

### xero_connections

A studio's link to its Xero organisation. One per studio. Tokens are encrypted with CREDENTIALS_KEY.

| Column | Type | Key | Notes |
|---|---|---|---|
| `studio_id` | uuid | PK, FK to `studios.id` | On delete: cascade. |
| `status` | text |  | connected, or needs_reconnect when Xero has stopped accepting the saved sign in. |
| `connection_id` | text |  | Optional. Xero's id for this app's link to the organisation, used to disconnect. |
| `tenant_id` | text |  |  |
| `tenant_name` | text |  |  |
| `access_token_encrypted` | text |  |  |
| `refresh_token_encrypted` | text |  |  |
| `access_expires_at` | timestamptz |  |  |
| `sales_account_code` | text |  | Optional. How the studio's records map onto its Xero accounts. Empty until chosen on the settings screen. |
| `purchases_account_code` | text |  | Optional. |
| `sales_tax_type` | text |  | Optional. |
| `purchases_tax_type` | text |  | Optional. |
| `bank_account_id` | text |  | Optional. The bank account supplier batch payments are made from. |
| `card_account_id` | text |  | Optional. The account card payments are recorded against in Xero, usually a clearing account for the payment provider. |
| `tracking_category_name` | text |  | Optional. A Xero tracking category that gets one option per project, so reports can be split by project. |
| `branding_theme_id` | text |  | Optional. |
| `approve_invoices` | boolean |  | Whether client invoices arrive in Xero already approved, or as drafts for the bookkeeper to approve. |
| `connected_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `connected_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### xero_links

Which Xero contact a client or supplier is.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `kind` | text |  | client or supplier |
| `local_id` | uuid |  |  |
| `xero_id` | text |  |  |
| `created_at` | timestamptz |  |  |

Constraints: unique index on (`studio_id`, `kind`, `local_id`).

### xero_sync_log

What was sent to and read from Xero, and whether it worked. Shown on the accounting settings screen.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `action` | text |  |  |
| `target_type` | text |  | Optional. |
| `target_id` | text |  | Optional. |
| `ok` | boolean |  |  |
| `message` | text |  |  |
| `created_at` | timestamptz |  |  |

### invoices

An invoice to a client. Amounts include GST and never show trade cost.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `client_id` | uuid | FK to `clients.id` | On delete: cascade. |
| `kind` | text |  | deposit, progress or final |
| `status` | text |  | draft: only here. in_xero: sent to Xero and waiting on payment. part_paid, paid, voided: as Xero reports. |
| `title` | text |  |  |
| `issue_date` | date |  |  |
| `due_date` | date |  |  |
| `total_cents` | integer |  |  |
| `amount_paid_cents` | integer |  |  |
| `xero_invoice_id` | text |  | Optional. |
| `xero_number` | text |  | Optional. |
| `xero_status` | text |  | Optional. |
| `online_url` | text |  | Optional. The page where the client can view and pay the invoice. |
| `synced_at` | timestamptz |  | Optional. |
| `sync_error` | text |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### invoice_lines

Lines of a client invoice.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `invoice_id` | uuid | FK to `invoices.id` | On delete: cascade. |
| `slot_id` | uuid | FK to `room_slots.id` | Optional. On delete: set null. |
| `description` | text |  |  |
| `quantity` | integer |  |  |
| `unit_cents` | integer |  | For one, including GST. Negative on the line that takes off amounts already invoiced. |
| `sort_order` | integer |  |  |

### bills

A supplier's bill for an order. Amounts are what the studio pays, including GST.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `supplier_id` | uuid | FK to `suppliers.id` | On delete: cascade. |
| `request_id` | uuid | FK to `supplier_requests.id` | Optional. On delete: set null. The purchase order this bill is for. |
| `status` | text |  | draft: only here. in_xero: in Xero awaiting approval. approved: approved to pay. part_paid, paid, voided. |
| `supplier_reference` | text |  | The number on the supplier's own invoice. |
| `issue_date` | date |  |  |
| `due_date` | date |  |  |
| `total_cents` | integer |  |  |
| `amount_paid_cents` | integer |  |  |
| `xero_invoice_id` | text |  | Optional. |
| `xero_status` | text |  | Optional. |
| `xero_batch_payment_id` | text |  | Optional. |
| `synced_at` | timestamptz |  | Optional. |
| `sync_error` | text |  | Optional. |
| `created_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

Constraints: unique index on (`request_id`).

### bill_lines

Lines of a supplier bill.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `bill_id` | uuid | FK to `bills.id` | On delete: cascade. |
| `description` | text |  |  |
| `quantity` | integer |  |  |
| `unit_cents` | integer |  |  |
| `sort_order` | integer |  |  |

### payments

Each payment Xero has recorded against an invoice or a bill.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `invoice_id` | uuid | FK to `invoices.id` | Optional. On delete: cascade. |
| `bill_id` | uuid | FK to `bills.id` | Optional. On delete: cascade. |
| `xero_payment_id` | text |  |  |
| `paid_on` | date |  |  |
| `amount_cents` | integer |  |  |
| `created_at` | timestamptz |  |  |

Constraints: unique index on (`studio_id`, `xero_payment_id`).

### card_payments

A client paying an invoice by card through the payment provider's hosted checkout. Card numbers never reach us. One row per checkout session, so a repeated notice from the provider is recognised.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `invoice_id` | uuid | FK to `invoices.id` | On delete: cascade. |
| `stripe_session_id` | text | Unique |  |
| `payment_intent_id` | text |  | Optional. |
| `amount_cents` | integer |  |  |
| `fee_cents` | integer |  | Optional. The provider's fee, when it has been read. The bookkeeper reconciles it against the payout. |
| `status` | text |  | pending: checkout opened. paid: money received. expired: checkout closed without paying. |
| `paid_at` | timestamptz |  | Optional. |
| `xero_status` | text |  | Recording the payment in Xero. queued until it has been, then recorded, or failed with the reason. |
| `xero_payment_id` | text |  | Optional. |
| `xero_error` | text |  | Optional. |
| `started_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

## Finance Settings

How the studio runs its books. Read by the Finance page and by new invoices.

Schema: `lib/db/schema/accounting.ts`.

```mermaid
erDiagram
  studios ||--o| studio_finance_settings : "studio_id"
```

### studio_finance_settings

How the studio runs its books: GST registration, how often it lodges a BAS, and the defaults for new invoices. One row per studio. Until a studio saves this, the defaults below apply.

| Column | Type | Key | Notes |
|---|---|---|---|
| `studio_id` | uuid | PK, FK to `studios.id` | On delete: cascade. |
| `gst_registered` | boolean |  | Registered studios charge and claim GST at 10%. Unregistered studios have no GST in their figures. |
| `bas_period` | text |  | quarterly or monthly. |
| `payment_terms_days` | integer |  | Days from the invoice date to the due date on new client invoices. |
| `deposit_percent_bps` | integer |  | The deposit suggested on a new invoice, in basis points (5000 = 50%). |
| `financial_year_start_month` | integer |  | The month the financial year starts, 1 to 12. July in Australia. |
| `updated_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `updated_at` | timestamptz |  |  |

## Messages and Inbox

The conversation between a client and the studio on a project. The inbox has no table of its own: `lib/inbox/feed.ts` builds it from records in other tables, and `memberships.inbox_seen_at` remembers when each person last looked.

Schema: `lib/db/schema/messages.ts`.

```mermaid
erDiagram
  projects ||--o{ project_messages : "project_id"
  users |o--o{ project_messages : "author_user_id"
```

### project_messages

One conversation per project between the client and the studio. A message written by the studio is read by the studio already, and one written by the client is read by the client already, so each side only counts what the other side wrote. The author's name is kept so the thread still reads well if the person leaves.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `author_user_id` | text | FK to `users.id` | Optional. On delete: set null. |
| `author_name` | text |  |  |
| `from_studio` | boolean |  |  |
| `body` | text |  |  |
| `created_at` | timestamptz |  |  |
| `read_by_client_at` | timestamptz |  | Optional. |
| `read_by_studio_at` | timestamptz |  | Optional. |

## Site Visits

Notes, photos, voice notes and measurements captured on site.

Schema: `lib/db/schema/site-visits.ts`.

```mermaid
erDiagram
  projects ||--o{ site_visits : "project_id"
  site_visits ||--o{ site_visit_items : "visit_id"
  rooms |o--o{ site_visit_items : "room_id"
  inspiration_items |o--o{ site_visit_items : "inspiration_item_id"
```

| Enum | Values |
|---|---|
| `site_visit_item_kind` | `photo`, `voice`, `note`, `measurement` |
| `site_visit_status` | `capturing`, `processing`, `ready`, `applied`, `failed` |

### site_visits

A visit to the client's site, captured on a phone, then drafted by AI into brief additions and rooms.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `started_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `started_at` | timestamptz |  |  |
| `ended_at` | timestamptz |  | Optional. |
| `title` | text |  |  |
| `summary` | text |  | Optional. A short AI summary of the visit, editable on review. |
| `status` | site_visit_status |  |  |
| `draft` | jsonb |  | Optional. The AI draft waiting for review (see lib/ai/site-visit.ts). Never applied to the project without review. |
| `error` | text |  | Optional. |

### site_visit_items

One thing captured on a visit: a photo, a voice note, a typed note or a measurement.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `visit_id` | uuid | FK to `site_visits.id` | On delete: cascade. |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `kind` | site_visit_item_kind |  |  |
| `room_id` | uuid | FK to `rooms.id` | Optional. On delete: set null. Tagged to an existing room, or to a room named on site that does not exist yet. |
| `room_name` | text |  | Optional. |
| `blob_pathname` | text |  | Optional. Private file store pathname for photos and voice notes. |
| `content_type` | text |  | Optional. |
| `size_bytes` | integer |  | Optional. |
| `text` | text |  | Optional. The note, or the voice note's transcript once transcribed. |
| `measurement` | jsonb |  | Optional. |
| `inspiration_item_id` | uuid | FK to `inspiration_items.id` | Optional. On delete: set null. Set when a photo was copied to the project's Inspiration as an existing room photo. |
| `created_at` | timestamptz |  |  |
| `transcribed_at` | timestamptz |  | Optional. |

## Finishes and Samples

The studio's library of surfaces, where they are used on projects, and physical samples asked for from suppliers.

Schema: `lib/db/schema/finishes.ts`.

```mermaid
erDiagram
  suppliers |o--o{ finishes : "supplier_id"
  projects ||--o{ project_finishes : "project_id"
  rooms |o--o{ project_finishes : "room_id"
  finishes ||--o{ project_finishes : "finish_id"
  projects |o--o{ sample_requests : "project_id"
  finishes |o--o{ sample_requests : "finish_id"
  products |o--o{ sample_requests : "product_id"
  suppliers |o--o{ sample_requests : "supplier_id"
```

| Enum | Values |
|---|---|
| `finish_kind` | `paint`, `tile`, `flooring`, `fabric`, `stone`, `timber`, `wallpaper`, `other` |
| `project_finish_status` | `proposed`, `approved` |
| `sample_status` | `requested`, `ordered`, `arrived`, `returned` |

### finishes

The studio's library of surfaces: paints, tiles, floors, fabrics and the like. Shared by every project.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `kind` | finish_kind |  |  |
| `name` | text |  |  |
| `brand` | text |  | Optional. |
| `code` | text |  | Optional. The maker's own code or colour reference, such as a paint colour number. |
| `colour_hex` | text |  | Optional. A plain colour for the swatch, as #rrggbb. Used when there is no picture. |
| `image_pathname` | text |  | Optional. An uploaded picture in the private store, or a picture address on the supplier's site. |
| `image_content_type` | text |  | Optional. |
| `image_url` | text |  | Optional. |
| `supplier_id` | uuid | FK to `suppliers.id` | Optional. On delete: set null. |
| `finish` | text |  | Optional. The sheen or surface, such as matte, satin, honed or brushed. |
| `notes` | text |  | Optional. |
| `price_note` | text |  | Optional. A short price guide in words, such as "$95 per 4 L" or "$120 per m²". |
| `tags` | text[] |  |  |
| `created_at` | timestamptz |  |  |
| `updated_at` | timestamptz |  |  |

### project_finishes

A finish used on a project, optionally in one room, with where it goes.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | On delete: cascade. |
| `room_id` | uuid | FK to `rooms.id` | Optional. On delete: cascade. |
| `finish_id` | uuid | FK to `finishes.id` | On delete: cascade. |
| `location` | text |  | Where in the room it goes, such as "Feature wall" or "Floor". |
| `status` | project_finish_status |  |  |
| `created_at` | timestamptz |  |  |

### sample_requests

A physical sample asked for from a supplier: a swatch, tile, board or fabric cutting.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | On delete: cascade. |
| `project_id` | uuid | FK to `projects.id` | Optional. On delete: set null. |
| `finish_id` | uuid | FK to `finishes.id` | Optional. On delete: set null. |
| `product_id` | uuid | FK to `products.id` | Optional. On delete: set null. |
| `supplier_id` | uuid | FK to `suppliers.id` | Optional. On delete: set null. |
| `description` | text |  |  |
| `quantity` | integer |  |  |
| `status` | sample_status |  |  |
| `requested_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `requested_at` | timestamptz |  |  |
| `arrived_at` | timestamptz |  | Optional. |
| `due_back_on` | date |  | Optional. When a borrowed sample has to go back to the supplier. Shown as a reminder once it has arrived. |
| `notes` | text |  | Optional. |
| `updated_at` | timestamptz |  |  |

## Security and Audit

Sign in history, request counters, the audit log and support requests.

Schema: `lib/db/schema/security.ts`, `lib/db/schema/auth.ts`, `lib/db/schema/studio.ts`.

```mermaid
erDiagram
  users ||--o{ sign_in_events : "user_id"
  studios |o--o{ sign_in_events : "studio_id"
  studios |o--o{ audit_log : "studio_id"
  users |o--o{ audit_log : "user_id"
  studios |o--o{ support_requests : "studio_id"
  users |o--o{ support_requests : "user_id"
  rate_limits
```

### sign_in_events

One row each time someone signs in, or fails to with a wrong code. Kept for account security and shown to studio admins on the Team pages and to each person under Settings > Security. Kept for twelve months (see lib/team/rules.ts, signInRetentionCutoff).

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `user_id` | text | FK to `users.id` | On delete: cascade. |
| `studio_id` | uuid | FK to `studios.id` | Optional. On delete: set null. |
| `session_id` | text |  | Optional. The session this sign in started, so each signed-in device can show where it signed in from. Not a foreign key, because the record outlives the session. |
| `at` | timestamptz |  |  |
| `method` | text |  |  |
| `success` | boolean |  |  |
| `ip_address` | text |  | Optional. |
| `city` | text |  | Optional. Approximate place from the network, as given by the host. Never a precise location. |
| `region` | text |  | Optional. |
| `country` | text |  | Optional. |
| `user_agent` | text |  | Optional. |
| `browser` | text |  | Optional. |
| `os` | text |  | Optional. |
| `device_type` | text |  | Optional. |

### rate_limits

Request counters for rate limits. Used by Better Auth for its own routes and by lib/security/rate-limit for ours. Kept in the database because each request may be served by a different server instance.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | text | PK |  |
| `key` | text | Unique |  |
| `count` | integer |  |  |
| `last_request` | bigint |  | Milliseconds since 1970, when the current window started. |

### audit_log

Who did what, for actions that matter: team changes, sends, approvals, stage moves, Xero and security events.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | Optional. On delete: cascade. |
| `user_id` | text | FK to `users.id` | Optional. On delete: set null. |
| `action` | text |  |  |
| `target_type` | text |  | Optional. |
| `target_id` | text |  | Optional. |
| `meta` | jsonb |  | Optional. |
| `created_at` | timestamptz |  |  |

### support_requests

Requests sent from the Contact Support screen. Always saved, and emailed when `SUPPORT_EMAIL` is set.

| Column | Type | Key | Notes |
|---|---|---|---|
| `id` | uuid | PK |  |
| `studio_id` | uuid | FK to `studios.id` | Optional. On delete: cascade. |
| `user_id` | text | FK to `users.id` | Optional. On delete: set null. |
| `email` | text |  |  |
| `topic` | text |  |  |
| `subject` | text |  |  |
| `message` | text |  |  |
| `page_url` | text |  | Optional. |
| `status` | text |  |  |
| `created_at` | timestamptz |  |  |

## Planning

The dates that join a project up: its Installation and Target Completion milestones, each chosen item's order by date and each order line's expected delivery. Order by dates are worked out, not stored: the installation day less the supplier's lead time (or the studio default), plus `room_slots.order_by_shift_days`. Expected deliveries live in `line_deliveries.expected_delivery_date`, with each change in `line_eta_changes`. See `lib/planning/`.

Schema: `lib/db/schema/tasks.ts`, `lib/db/schema/assistants.ts`, `lib/db/schema/selection.ts`.

### planning_settings

The studio's planning defaults. One row per studio, made the first time it is saved.

| Column | Type | Key | Notes |
|---|---|---|---|
| `studio_id` | uuid | PK, FK to `studios.id` | On delete: cascade. |
| `default_lead_time_days` | integer |  | Default 56. Used for an item whose supplier has no lead time. |
| `default_template_id` | uuid | FK to `task_templates.id` | Optional. On delete: set null. The studio's default template, which projects are planned from. Empty means the Standard Residential Project. |
| `updated_by` | text | FK to `users.id` | Optional. On delete: set null. |
| `updated_at` | timestamptz |  |  |

### project_tasks.milestone

`project_tasks.milestone` is `installation`, `target_completion` or empty. A unique index on `(project_id, milestone)` keeps at most one of each per project, so making the milestones again never adds a second.

## Migrations

Migrations are numbered SQL files in `lib/db/migrations/`, written by `pnpm db:generate` and applied by `pnpm db:migrate`. See [Migrations](operations/migrations.md).

## Related

- [Multi-Tenancy](architecture/multi-tenancy.md)
- [Architecture](ARCHITECTURE.md)
- [Glossary](reference/glossary.md)
