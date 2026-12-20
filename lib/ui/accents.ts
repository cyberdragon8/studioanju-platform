// The accent colours, as whole class names so Tailwind finds them. Each has a solid fill (with readable text),
// a soft tint, and a text colour.
export type Accent = "clay" | "sage" | "ochre" | "slate" | "plum" | "olive";

export const accentSolid: Record<Accent, string> = {
  clay: "bg-clay text-white dark:text-[#1c1a18]",
  sage: "bg-sage text-white dark:text-[#1c1a18]",
  ochre: "bg-ochre text-white dark:text-[#1c1a18]",
  slate: "bg-slate text-white dark:text-[#1c1a18]",
  plum: "bg-plum text-white dark:text-[#1c1a18]",
  olive: "bg-olive text-white dark:text-[#1c1a18]",
};

export const accentSoft: Record<Accent, string> = {
  clay: "bg-clay/12 text-clay",
  sage: "bg-sage/12 text-sage",
  ochre: "bg-ochre/12 text-ochre",
  slate: "bg-slate/12 text-slate",
  plum: "bg-plum/12 text-plum",
  olive: "bg-olive/12 text-olive",
};

export const accentText: Record<Accent, string> = {
  clay: "text-clay",
  sage: "text-sage",
  ochre: "text-ochre",
  slate: "text-slate",
  plum: "text-plum",
  olive: "text-olive",
};

/** Each of the six project steps keeps one colour everywhere it appears. */
export const phaseAccent: Record<string, Accent> = {
  brief: "slate",
  design: "ochre",
  presentation: "plum",
  ordering: "clay",
  installation: "olive",
  handover: "sage",
};

/** The colour for a stored stage: the colour of its step, so Concept and Selection both show as Design. */
export const stageAccent: Record<string, Accent> = {
  brief: phaseAccent.brief,
  concept: phaseAccent.design,
  selection: phaseAccent.design,
  presentation: phaseAccent.presentation,
  approved: phaseAccent.presentation,
  ordering: phaseAccent.ordering,
  complete: phaseAccent.handover,
};

/** The calendar shows one more type of entry than there are accents, so tasks have a colour of their own there. */
export type CalendarAccent = Accent | "teal";
export const calendarSolid: Record<CalendarAccent, string> = { ...accentSolid, teal: "bg-teal text-white dark:text-[#1c1a18]" };
export const calendarSoft: Record<CalendarAccent, string> = { ...accentSoft, teal: "bg-teal/12 text-teal" };
