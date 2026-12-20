// A plan name worked out from the uploaded file, so the designer rarely has to type one. The level wins when the file
// name says it (Ground Floor, Upper Floor, Level 2). A camera or scan name such as IMG_2041 becomes Floor Plan.

const levels: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  [/\b(ground|gf|lower ground|lg)\b/, (m) => (m[1].startsWith("l") ? "Lower Ground Floor" : "Ground Floor")],
  [/\bbasement\b/, "Basement"],
  [/\b(upper|up|top)\b/, "Upper Floor"],
  [/\bfirst\b/, "First Floor"],
  [/\bsecond\b/, "Second Floor"],
  [/\b(level|lvl|l)\s?(\d{1,2})\b/, (m) => `Level ${Number(m[2])}`],
  [/\bloft\b/, "Loft"],
  [/\battic\b/, "Attic"],
  [/\bmezzanine\b/, "Mezzanine"],
];

const generic = /^(img|dsc|scan|image|photo|pxl|screenshot|document|doc|file|untitled|plan|floorplan|floor plan|fp|download)[\s\d]*$/;

const title = (text: string) =>
  text
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

/** A Title Case plan name from a file name, and the chosen page of a multi page PDF. */
export function planNameFromFile(fileName: string, page?: number): string {
  const base = fileName
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[_\-.]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  for (const [pattern, name] of levels) {
    const m = base.match(pattern);
    if (m) return typeof name === "string" ? name : name(m);
  }
  const words = base.replace(/\b(floor ?plan|plan|drawing|dwg|rev [a-z0-9]+|final|v\d+)\b/g, " ").replace(/\s+/g, " ").trim();
  const usable = words.length >= 3 && !generic.test(base) && !/\d{3,}/.test(words) && words.length <= 40;
  const name = usable ? title(words) : "Floor Plan";
  return page && page > 1 && name === "Floor Plan" ? `Floor Plan, Page ${page}` : name;
}
