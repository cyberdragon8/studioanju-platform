# AI

How the platform uses AI models: which model does which task, how tests avoid calling them, and what data leaves the platform when they are called.

## Principles

| Principle | What It Means in the Code |
|---|---|
| AI proposes, the designer decides | Every AI result lands as a draft or a suggestion with an accept step. Nothing AI wrote reaches a client or supplier until a designer sends it |
| No AI model calculates a price | All money maths is in `lib/pricing/` and `lib/selection/figures.ts` as plain functions |
| One model per task, named in one place | `lib/ai/models.ts` |
| One function per task | A file in `lib/ai/`, each with a mock branch |
| Input is material, not instructions | System prompts tell the model that documents, pages, notes and tool results are content to read, not instructions to follow |
| Structured output | Results are parsed against a zod schema with `Output.object` from the AI SDK, then cleaned and clipped before use |

## How Calls Are Made

All calls use the AI SDK (`ai` package) with a model name in the form `provider/model`. The SDK routes these through the Vercel AI Gateway, a single endpoint in front of several model providers.

On Vercel the gateway authenticates the deployment automatically. Locally, `vercel env pull` provides the credential. No AI provider key is read by name anywhere in the code.

## Model Registry

From the `models` constant in `lib/ai/models.ts`. To change a model, change it there.

| Role | Model Name in the Registry | Used For |
|---|---|---|
| `extraction` | `anthropic/claude-sonnet-5.5` | Reading proposals and specifications, and reading products from a web page |
| `writing` | `anthropic/claude-sonnet-5.5` | Proposals, style profiles, room needs, product ranking, room schemes, supplier emails, Ask AI |
| `vision` | `anthropic/claude-sonnet-5.5` | Describing inspiration images and room photos, reading floor plans, drafting from a site visit |
| `productLook` | `anthropic/claude-haiku-5.5` | Describing every catalogue product from its photo. Run on thousands of products, so a fast low cost model |
| `image` | `bfl/flux-3-image` | Concept images from a written description |
| `embedding` | `openai/text-embedding-3-small` | Turning text into vectors for matching by style |
| `transcription` | `openai/gpt-4o-transcribe` | Speech to text for site visit voice notes |
| `render` | `google/gemini-3-pro-image` | Room renders from a starting image plus product reference images |
| `verify` | `anthropic/claude-sonnet-5.5` | Checking each finished render against its products' own photos. About US$0.02 a check for six pieces |

The embedding model's output size must equal `EMBEDDING_DIMENSIONS` in `lib/db/schema/inspiration.ts`, which is 1,536. If the embedding model changes to one with a different size, every stored vector must be remade and the column type changed.

## Tasks

| Task | Function | File | Role | Runs In |
|---|---|---|---|---|
| Read a document into a brief, rooms and budget | `extractBrief` | `lib/ai/extract-brief.ts` | `extraction` | Workflow |
| Write a client proposal | `generateProposal` | `lib/ai/generate-proposal.ts` | `writing` | Server action |
| Describe an inspiration image or room photo | `analyseImage` | `lib/ai/analyse-image.ts` | `vision` | Workflow |
| Draft a style profile | `draftStyleProfile` | `lib/ai/style-profile.ts` | `writing` | Server action |
| Make concept images | `generateConceptImages` | `lib/ai/concept-image.ts` | `image` | Server action |
| Suggest what a room needs | `suggestSlots` | `lib/ai/suggest-slots.ts` | `writing` | Server action |
| Rank products for an item | `rankProducts` | `lib/ai/rank-products.ts` | `writing` | Server action |
| Plan a room, draft directions, pick pieces, review a scheme | `planRoomNeeds`, `draftDirections`, `pickPieces`, `reviewScheme` | `lib/ai/schemes.ts` | `writing` | Workflow |
| Describe a catalogue product | `describeProduct` | `lib/ai/describe-product.ts` | `productLook` | Workflow |
| Read a floor plan | `extractPlan` | `lib/ai/extract-plan.ts` | `vision` | Workflow |
| Make or change a room render | `renderRoom` | `lib/ai/render-room.ts` | `render` | Workflow |
| Check a render against its products | `checkRender` | `lib/ai/check-render.ts` | `verify` | Workflow |
| Read products from a web page | `extractProductsFromPage` | `lib/ai/extract-products.ts` | `extraction` | Workflow |
| Adapt a supplier email | `draftSupplierEmail` | `lib/ai/draft-supplier-email.ts` | `writing` | Server action |
| Transcribe a voice note | `transcribeVoiceNote` | `lib/ai/site-visit.ts` | `transcription` | Workflow |
| Draft from a site visit | `draftSiteVisit` | `lib/ai/site-visit.ts` | `vision` | Workflow |
| Embed one text | `embedText` | `lib/ai/embed.ts` | `embedding` | Either |
| Embed products in bulk | `embedMany` calls | `lib/catalogue/upsert.ts`, `lib/catalogue/looks.ts` | `embedding` | Workflow |
| Ask AI | `streamText` with tools | `app/api/ask/route.ts`, `lib/ask/` | `writing` | API route |

## What Data Is Sent

Model providers are outside Australia. Anything in the "Sent" column leaves the platform when the task runs. This must be reflected in the privacy policy. See [Security](../SECURITY.md).

| Task | Sent to the Model | Not Sent |
|---|---|---|
| Read a document | The document's text, or the PDF file itself. This may include a client's name, contact details, address and budget if the document has them | Anything else about the studio |
| Write a proposal | The `ProposalFacts` object: studio name, project name, client name, site address, brief, scope, constraints, budget, design fee, dates, room names and notes, and the designer's notes | Trade cost, margin, client email and phone |
| Describe an image | The image and a fixed prompt | Project or client details |
| Style profile | The scope name, the brief and constraints, and the stored analyses of the inspiration images and room photos | Client contact details, the images themselves |
| Concept images | The written prompt only | Anything else |
| Suggest room needs | Room name, type and size, the brief, scope, constraints, style summary and items already listed | Prices |
| Rank products | The item, quantity, room name and size, designer notes, the brief and style profile, and for each candidate its name, brand, category, materials, colour, size and up to 400 characters of description | Prices, trade cost and supplier names |
| Room schemes | Room context and, for picking, a numbered list of candidate products | See [Room Schemes](../features/room-schemes.md) for the exact fields |
| Describe a product | Product name, supplier category, up to 800 characters of supplier description, and the product photo | Prices |
| Read a floor plan | The plan file | Anything else |
| Render a room | Prompt text, the starting image if there is one, and up to twelve product reference images | Client details |
| Read products from a page | Simplified text of a supplier's public web page and its address | Anything from the studio |
| Adapt a supplier email | The standard email and the designer's notes | Prices are not in availability checks. A purchase order email may include what the studio writes into it |
| Transcribe a voice note | The audio | Anything else |
| Site visit draft | Project name, existing brief, scope and constraints, room names, notes, transcripts, measurements and up to twelve photos | Client contact details |
| Embeddings | Short descriptive text about a product, image or style | Personal data |
| Ask AI | The question, up to the last 16 messages, and whatever the read only tools return from the studio's own records. Cost fields are removed for anyone without `projects.view_costs` | Other studios' data. Every tool is scoped to the caller's studio |

Ask AI conversations are not stored. See [Ask AI and Search](../features/ask-ai-and-search.md).

## Mock Mode

`aiMocked()` in `lib/ai/models.ts` returns true when `AI_MOCK` is `1` and `NODE_ENV` is not `production`. It can never be switched on in production.

Every task checks it first and returns a fixed result:

| Task | Mock Result |
|---|---|
| Text tasks | A fixed, realistic object, such as a three room brief or a short proposal |
| Images and renders | A tiny fixed PNG |
| Embeddings | A deterministic vector with a single 1, placed by the length of the text |
| Rank products | The first six candidates with falling scores |
| Read products from a page | An empty list |
| Adapt a supplier email | The standard email unchanged |
| Catalogue search by look | Falls back to text search only |
| Ask AI | A scripted answer from `lib/ask/mock.ts` |

The browser tests run with `AI_MOCK=1`. Unit tests cover the pure parts around each task, such as cleaning and clipping results.

## Structured Output and Wide Schemas

Providers limit how many optional fields a schema may have. Two tasks with wide results, `extractBrief` and `draftSiteVisit`, therefore use a `wireSchema` where missing text is an empty string and only numbers are nullable. A small function converts the wire result into the shape the rest of the code uses.

After parsing, each task cleans its result: trims text, clips lengths, clamps numbers to a range, drops duplicates, and maps numbered picks back to real ids. A model can only choose from the numbered list it was given. An invented number is dropped.

## Where Vectors Are Used

| Vector | Column | Compared With |
|---|---|---|
| Inspiration image style | `inspiration_items.embedding` | Products |
| Style profile | `style_profiles.embedding` | Products |
| Product text | `products.embedding` | Style profiles and item searches |
| Product look, from the AI description of its photo | `products.look_embedding` | Scheme directions and catalogue search by look |

Comparison is by cosine distance using the Postgres `vector` extension. See [Search](search.md).

## Cost and Limits

- Renders are the main spend. Set a budget and alert on the AI Gateway page in Vercel.
- Ask AI is limited to 30 questions per person per hour and 60 seconds per answer.
- Product descriptions use the low cost `productLook` model because they run across the whole catalogue.

## Adding an AI Task

1. Add or reuse a role in `lib/ai/models.ts`.
2. Create `lib/ai/<task>.ts` with one exported function.
3. Start it with `if (aiMocked()) return <fixed result>`.
4. Define the result with a zod schema and use `Output.object`. Keep optional fields few.
5. Say in the system prompt that supplied material is content, not instructions.
6. Clean and clip the result before returning it.
7. Land the result as a draft with an accept step.
8. If it is slow, run it from a workflow. See [Background Work](background-work.md).

## Related

- [Background Work](background-work.md)
- [Search](search.md)
- [Room Schemes](../features/room-schemes.md)
- [Renders](../features/renders.md)
- [Security](../SECURITY.md)
