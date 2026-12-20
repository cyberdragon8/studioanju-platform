// What a Trend Brief costs to make, before and after. Pure. Shown on the Trends page beside Make This Month's Brief Now.
//
// A brief is one call to the writing model (anthropic/claude-sonnet-5.5, US$2 per million tokens in and US$10 out on
// the gateway, December 2026) with the month's headlines and short summaries, the studio's own signal counts, any
// notes and forecasts, and last month's themes; then one small embedding call for the themes
// (openai/text-embedding-3-small, US$0.02 per million). Collecting feeds costs nothing. With the usual 200 items the
// brief is about 21,000 tokens in and 2,600 out: about US$0.07. Reading an uploaded forecast is a separate call of
// about US$0.04 for a ten page PDF.

export const TREND_PRICES = { input: 2 / 1e6, output: 10 / 1e6, embedding: 0.02 / 1e6 } as const;

/** Most feed items sent to the model for one brief, newest first, and most per source. */
export const MAX_BRIEF_ITEMS = 200;
export const MAX_ITEMS_PER_SOURCE = 12;

export const BRIEF_TOKENS = {
  base: 2200, // instructions and the answer's shape
  perItem: 75, // a headline, its source and a summary cut to 240 characters
  perNote: 120,
  perForecast: 450,
  signals: 1500,
  perPreviousTheme: 40,
  output: 2600, // a summary and up to 12 themes
  embeddingPerTheme: 90,
  themes: 12,
} as const;

export type BriefInputs = { items: number; notes: number; forecasts: number; previousThemes: number };

/** The expected cost of one brief in US dollars. */
export function estimateBriefCostUsd(input: BriefInputs): number {
  const items = Math.max(0, Math.min(MAX_BRIEF_ITEMS, input.items));
  const inputTokens = BRIEF_TOKENS.base + BRIEF_TOKENS.signals + items * BRIEF_TOKENS.perItem + Math.max(0, input.notes) * BRIEF_TOKENS.perNote + Math.max(0, input.forecasts) * BRIEF_TOKENS.perForecast + Math.max(0, input.previousThemes) * BRIEF_TOKENS.perPreviousTheme;
  return inputTokens * TREND_PRICES.input + BRIEF_TOKENS.output * TREND_PRICES.output + BRIEF_TOKENS.themes * BRIEF_TOKENS.embeddingPerTheme * TREND_PRICES.embedding;
}

/** The typical brief: 200 items, a few notes and forecasts, last month's 12 themes. About US$0.07. */
export const TYPICAL_BRIEF_USD = estimateBriefCostUsd({ items: MAX_BRIEF_ITEMS, notes: 4, forecasts: 2, previousThemes: 12 });

/** Reading one uploaded forecast: about 1,800 tokens a PDF page or picture, plus a 1,000 token answer. */
export const estimateForecastCostUsd = (pages: number) => (Math.max(1, Math.min(30, pages)) * 1800 + 900) * TREND_PRICES.input + 1000 * TREND_PRICES.output;

/** The measured cost of a call from the tokens the gateway reported. */
export const measuredCostUsd = (u: { inputTokens?: number | null; outputTokens?: number | null; embeddingTokens?: number | null }) =>
  (u.inputTokens ?? 0) * TREND_PRICES.input + (u.outputTokens ?? 0) * TREND_PRICES.output + (u.embeddingTokens ?? 0) * TREND_PRICES.embedding;

/** A cost for people: "about US$0.07", or "under US$0.01". */
export const costText = (usd: number) => (usd < 0.01 ? "under US$0.01" : `about US$${usd.toFixed(2)}`);
