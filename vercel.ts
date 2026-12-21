import type { VercelConfig } from "@vercel/config/v1";

// Functions run in Sydney, next to the Neon database.
export const config: VercelConfig = {
  framework: "nextjs",
  regions: ["syd1"],
  // The first runs at 3am Brisbane time and brings new pins in from linked Pinterest boards.
  crons: [
    { path: "/api/cron/pinterest-sync", schedule: "0 17 * * *" },
    // Every five minutes: queue supplier imports whose time slot has arrived, and start waiting ones, six at a time.
    { path: "/api/cron/scrape-due", schedule: "*/5 * * * *" },
    // 9am Brisbane time: one reminder for presentations still waiting on a client after three days.
    { path: "/api/cron/presentation-reminders", schedule: "0 23 * * *" },
    // 9:30am Brisbane time: one reminder for proposals still waiting to be signed before their link runs out.
    { path: "/api/cron/signing-reminders", schedule: "30 23 * * *" },
    // 5am Brisbane time: check invoices and bills still open in Xero, in case a payment notice was missed.
    { path: "/api/cron/xero-sync", schedule: "0 19 * * *" },
    // 10am Brisbane time on the first of each month: last month's summary email to studio admins.
    { path: "/api/cron/monthly-summary", schedule: "0 0 1 * *" },
    // Every ten minutes: send scheduled project mail, bring due follow ups back, and the 7am daily mail digest.
    { path: "/api/cron/mail", schedule: "*/10 * * * *" },
    // 7am Monday Brisbane time (9pm Sunday UTC): the weekly summary of every active project, and its email.
    { path: "/api/cron/weekly-summaries", schedule: "0 21 * * 0" },
    // 9am Brisbane time: payment reminders for client invoices, for studios that have switched them on.
    { path: "/api/cron/payment-reminders", schedule: "5 23 * * *" },
    // 2am Brisbane time: bring the assistant's knowledge index up to date for every studio. Only changed records are embedded.
    { path: "/api/cron/knowledge", schedule: "0 16 * * *" },
    // Every 15 minutes while the new catalogue catches up: queue the ingest pipeline for any supplier with products not
    // yet ready (pictures, search and look-alikes). A supplier already being processed is left to finish.
    { path: "/api/cron/ingest", schedule: "*/15 * * * *" },
    // 2:30am Brisbane time: understand any project picture missed during the day, within a nightly cost limit.
    { path: "/api/cron/pictures", schedule: "30 16 * * *" },
    // 1:30am Brisbane time (and 11:30am too while the new catalogue catches up, then back to 1:30am only): profile products and embed their pictures, products on a project first, within the nightly
    // product cap and budget. Only products whose picture copy (the ingest runs above) is done or tried are taken.
    { path: "/api/cron/product-knowledge", schedule: "30 1,15 * * *" },
    // 6am Brisbane time on the first of each month (8pm UTC on the last days of the month before; the route acts only
    // when it is the first in Brisbane): a draft Trend Brief for each studio that has Collect Monthly Trend Briefs on.
    { path: "/api/cron/trends", schedule: "0 20 28-31 * *" },
  ],
};
