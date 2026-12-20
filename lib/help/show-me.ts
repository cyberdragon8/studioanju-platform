import { getHowTo, type HowTo } from "@/content/help/howto";
import { captured } from "@/content/learn/manifest";
import { allSteps, getStep } from "@/content/learn/modules";

// Shared by help articles and topic pages: an article's picture, and its Show Me tour on the real page.

/** The Learn steps of a how-to's Show Me tour, in order, leaving out any that no longer exist. */
export function showMeTour(howTo: HowTo) {
  return (howTo.showMe ?? [...new Set(howTo.steps.map((s) => s.picture))]).filter((id) => getStep(id));
}

/** Where Show Me starts for an article, or null when it has no lesson. */
export function showMeHref(slug: string) {
  const howTo = getHowTo(slug);
  if (!howTo) return null;
  const tour = showMeTour(howTo);
  if (!tour.length) return null;
  return `/learn/go/${encodeURIComponent(tour[0])}?tour=${encodeURIComponent(tour.join(","))}`;
}

/** Where Show Me starts for a Help home task: its own tour, else its article's, else its picture's step. */
export function taskShowMeHref(task: { article: string; picture: string; showMe?: string[] }) {
  const own = (task.showMe ?? []).filter((id) => getStep(id));
  if (own.length) return `/learn/go/${encodeURIComponent(own[0])}?tour=${encodeURIComponent(own.join(","))}`;
  const fromArticle = showMeHref(task.article);
  if (fromArticle) return fromArticle;
  return getStep(task.picture) ? `/learn/go/${encodeURIComponent(task.picture)}?tour=${encodeURIComponent(task.picture)}` : null;
}

/** The picture for an article's tile: its how-to's first picture, or any Learn step that links to it. */
export function articlePicture(slug: string) {
  const id = getHowTo(slug)?.steps[0]?.picture ?? allSteps.find((s) => s.help === slug)?.id;
  return id ? captured(id) : undefined;
}
