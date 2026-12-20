import { Footprints, Hand, Tags } from "lucide-react";
import { sampleTourView } from "@/lib/tour/sample";
import { TourViewerLoader } from "./tour-viewer-loader";

// The top of the Photo Tour page before the project has a tour of its own: a sample room to drag around, what the
// client will see, and three reasons to make one. The sample is an invented room with invented prices.
export function TourHero() {
  const view = sampleTourView();
  const tiles = [
    { icon: Hand, title: "Look Around Every Room", text: "Your client drags, or moves their iPad, to see the whole room." },
    { icon: Tags, title: "Their Real Products", text: "Each chosen piece is labelled with its name and price." },
    { icon: Footprints, title: "Walk Room to Room", text: "Arrows in each doorway lead to the next room." },
  ];
  return (
    <section aria-labelledby="tour-sample" data-guide="tour.sample" className="rise mb-6">
      <div className="relative">
        <TourViewerLoader view={view} autoRotate badge="Sample" caption="Drag to look around. This is a sample room." className="aspect-[4/3] sm:aspect-[21/9]" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-start">
        <div>
          <h2 id="tour-sample" className="text-2xl leading-tight">
            What Your Client Will See
          </h2>
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">Every room of their home, finished with the products you chose, as a picture they can stand inside.</p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-3">
          {tiles.map(({ icon: Icon, title, text }) => (
            <li key={title} className="rounded-2xl bg-card px-4 py-3.5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
              <Icon aria-hidden className="mb-2 size-5 text-foreground/70" strokeWidth={1.7} />
              <p className="text-sm font-semibold">{title}</p>
              <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
