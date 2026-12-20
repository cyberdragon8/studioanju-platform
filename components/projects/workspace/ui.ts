/**
 * Shared looks for the pages of a project, so every page lines up the same way. Use these with the Panel parts in
 * components/ui/panel, which are tightened inside the project workspace by "Project workspace" in globals.css.
 * A state is shown with <Pill>, which is quiet coloured words here, never a badge.
 */

/** A form that opens in place: a quiet box, small gaps, never wider than it needs to be. */
export const formBox = "grid max-w-3xl gap-3 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]";
/** A row of short fields side by side on wide screens. */
export const formRow = "grid gap-x-3 gap-y-3 sm:grid-cols-2";
/** The submit button and Cancel, in line with the fields. */
export const formActions = "flex flex-wrap items-center gap-2";
/** A label above a field that is not built with the shared form fields. */
export const fieldLabel = "mb-1 block text-[13px] font-medium";
/** A text field, select or date field that is not built with the shared form fields. */
export const fieldInput = "h-10 w-full rounded-md border border-input bg-card px-3 text-sm pointer-coarse:h-11";
/** A narrow field for a number, a date or an amount. */
export const fieldNarrow = "sm:max-w-40";
/** Cancel, and other second actions beside a main button. */
export const secondAction = "inline-flex h-9 items-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-coarse:h-11";
/** A row action shown as an icon. Give it a title (the tooltip) and an aria-label. */
export const iconAction = "flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:size-11";
export const iconActionDanger = "flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive pointer-coarse:size-11";
/**
 * A small outlined button, 32px high, with an icon before the words. The one look for a card or panel header action
 * (Open Brief, Show All, See Room Progress) and for a short action inside a tile or card. Keep the label short.
 */
export const smallAction =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-card px-3 text-[13px] font-medium text-foreground ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted hover:ring-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-60 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground pointer-coarse:h-10";
/** The same size with no outline, for an action on a row that sits among other rows (an activity link, a Set). */
export const quietAction =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-60 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground pointer-coarse:h-10";
/** The same size, filled, for the one main action in a small card. */
export const smallPrimary =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-foreground px-3 text-[13px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-60 [&_svg]:size-3.5 [&_svg]:shrink-0 pointer-coarse:h-10";
/**
 * The one main action of a page's lead card (Start Lesson), 44px high, with an icon after the words. It is filled
 * with the ink colour rather than bg-primary, so the icon stays a plain icon and never gets the terracotta tile.
 */
export const largePrimary =
  "inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-foreground px-5 text-sm font-semibold text-background shadow-[0_1px_2px_rgb(20_19_17/0.2),0_10px_24px_-14px_rgb(20_19_17/0.6)] transition-[opacity,transform] hover:-translate-y-px hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0 motion-reduce:hover:translate-y-0";
/** The outlined partner of largePrimary, for a second action beside it (Team Progress). */
export const largeAction =
  "inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-card px-5 text-sm font-medium text-foreground ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted hover:ring-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";
/** Words that go somewhere, only inside a sentence. An action on its own is a smallAction or quietAction button. */
export const textAction = "text-sm font-medium underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground";
/** A small picture at the start of a row. */
export const rowThumb = "size-12 shrink-0 rounded-lg bg-muted object-cover ring-1 ring-foreground/10";
/** A grid of pictures, and one picture in it. */
export const imageGrid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";
export const imageTile = "group relative overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10";
/** The second line of a row, and other small supporting words. */
export const quiet = "text-[13px] text-muted-foreground";
/** A figure at the right of a row. */
export const figure = "text-right tabular-nums";
/** What a list shows when it is empty: one calm line. Put the page's main action beside or under it. */
export const emptyLine = "text-sm text-muted-foreground";
