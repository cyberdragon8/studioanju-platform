// One place that names the model used for each job. All calls go through the Vercel AI Gateway.
export const models = {
  // Reading proposals and specifications (text and PDF) into structured data.
  extraction: "anthropic/claude-sonnet-5.5",
  // Writing client facing documents.
  writing: "anthropic/claude-sonnet-5.5",
  // Looking at inspiration images and room photos.
  vision: "anthropic/claude-sonnet-5.5",
  // Reading each incoming project email: its intent, suggested actions and which project it belongs to. Runs on
  // every email, so a fast low cost model. Replies themselves are drafted with the writing model.
  mailTriage: "anthropic/claude-haiku-5.5",
  // Sorting property listing photos into outside, a room inside, or a floor plan. Up to 60 photos a listing, a
  // short answer each, so a fast low cost model.
  listingPhoto: "anthropic/claude-haiku-5.5",
  // Describing every catalogue product's photo. Run on thousands of products, so a fast low cost model.
  productLook: "anthropic/claude-haiku-5.5",
  // Understanding every project picture (site photos, listing photos, floor plans, renders, photo tour pictures and
  // inspiration): room, style, colours, materials, every piece with its look and rough size. What Shop This Photo and
  // retrieval rely on, so a capable vision model. Pictures are shrunk to 1568 pixels first, which keeps each one to about
  // US$0.015 (docs/features/site-photos-and-listings.md).
  pictureUnderstanding: "anthropic/claude-sonnet-5.5",
  // The full product profile (lib/ai/profile-product.ts): up to six pictures plus the product's words, read into
  // style, palette, materials, upholstery, base, shape, scale and more. Run on every catalogue product, so a fast low
  // cost vision model. About a tenth of a cent a product (docs/features/product-knowledge.md).
  productProfile: "anthropic/claude-haiku-5.5",
  // Picture vectors for products, inspiration and photos, so a picture is matched to products picture to picture.
  // Text and pictures share its space, so words can be matched against pictures too. Picked from the live gateway
  // list (December 2026): the multimodal embedding model with the best quality for the price, about $0.00005 a picture.
  // Output size must equal IMAGE_EMBEDDING_DIMENSIONS.
  imageEmbedding: "google/gemini-embedding-2",
  // Concept images from a written description.
  image: "bfl/flux-3-image",
  // Turning style descriptions into vectors for matching. Output size must equal EMBEDDING_DIMENSIONS.
  embedding: "openai/text-embedding-3-small",
  // Speech to text for voice notes recorded on a site visit (webm or mp4 audio from the browser).
  transcription: "openai/gpt-4o-transcribe",
  // Photoreal room renders from a starting image plus product reference images. The best photoreal interior model on
  // the live gateway list (December 2026): the same trials as the photo tour below found it the only one to keep every
  // wall, doorway and window and follow each product's picture. Asked for at 4K with the shape the designer picks,
  // about US$0.25 a render with its pictures (docs/features/renders.md).
  render: "google/gemini-3-pro-image",
  // Checking each finished render against its products' own photos: does every piece match, and what else was drawn.
  // Needs careful side by side comparison of many images at once, so a capable vision model rather than a fast one.
  // Picked from the live gateway list (December 2026). Costs about the figure in docs/features/renders.md per check.
  verify: "anthropic/claude-sonnet-5.5",
  // Photo tour: a photoreal 360 degree picture of a room from a plain 360 degree view of the 3D model plus product
  // pictures. Chosen after side by side trials on the live gateway list (December 2026) against Gemini 3.1 Flash Image,
  // GPT Image 2 and Seedream 5.5: it was the only one that kept every wall, doorway and window in place, followed
  // placed furniture once the picture is centred on it, and stayed photoreal across the whole 360 degrees. Asked for at
  // its 4K size, which comes back about 5800 by 2900 for a 2:1 input. See docs/features/photo-tour.md.
  panorama: "google/gemini-3-pro-image",
  // Turning a meeting's transcript and notes into a summary, decisions, proposed brief changes and tasks.
  // The recording itself is transcribed with the transcription model above, one part at a time.
  meetingNotes: "anthropic/claude-sonnet-5.5",
  // Wording for the weekly project summary and the one line reason beside a budget swap. Both only reword
  // facts they are given, on many projects or products at once, so a fast low cost model.
  weeklySummary: "anthropic/claude-haiku-5.5",
  swapReason: "anthropic/claude-haiku-5.5",
  // The monthly Trend Brief (lib/trends/brief.ts): the month's headlines and short feed summaries, the studio's own
  // signal counts and last month's themes, turned into 6 to 12 themes. Once a month, and on demand by an admin, so a
  // capable model: about US$0.07 a brief (lib/trends/cost.ts). Also reads an uploaded colour forecast's pages.
  trends: "anthropic/claude-sonnet-5.5",
  // The studio assistant (Cmd K): answers questions from the studio's records and tools, streaming.
  assistant: "anthropic/claude-sonnet-5.5",
  // Three short follow up questions after each assistant answer. Tiny and frequent, so a fast low cost model.
  assistantFollowUps: "anthropic/claude-haiku-5.5",
} as const;

// Tests and local work without AI access set AI_MOCK=1. Never honoured in production.
export const aiMocked = () => process.env.AI_MOCK === "1" && process.env.NODE_ENV !== "production";
