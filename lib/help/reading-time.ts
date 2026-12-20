// About how long a help article takes to read: its words at 200 a minute, rounded up, never under one minute.
// Code, tags and diagram props are counted too, which roughly makes up for the time spent looking at pictures.

export function readingMinutes(source: string) {
  const words = source.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}
