import type { CapturedImage, CapturedStep, MarkerBox } from "@/content/learn/types";
import { cn } from "@/lib/utils";
import { LearnIcon } from "./icons";

const pct = (n: number) => `${(n * 100).toFixed(3)}%`;

/** The numbered markers over a picture. Each outlines its element and has its number at the top left corner. */
function Markers({ boxes, label, className }: { boxes: MarkerBox[]; label?: number; className?: string }) {
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0", className)}>
      {(label ? boxes.slice(0, 1) : boxes.slice(0, 3)).map((b, i) => (
        <div key={i} className="absolute" style={{ left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h) }}>
          <div className="absolute -inset-1.5 rounded-lg ring-2 ring-clay/80" />
          <span
            className="learn-pulse absolute -left-4 -top-4 flex size-8 items-center justify-center rounded-full bg-clay font-semibold text-base text-white shadow-[var(--shadow-soft)]"
            style={{ animationDelay: `${i * 0.4}s` }}
          >
            {label ?? i + 1}
          </span>
        </div>
      ))}
    </div>
  );
}

function Img({ image, alt, className, priority }: { image: CapturedImage; alt: string; className?: string; priority?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small pre-sized pictures, already compressed by pnpm learn:capture
    <img src={image.src} width={image.width} height={image.height} alt={alt} loading={priority ? "eager" : "lazy"} decoding="async" className={cn("block h-auto w-full", className)} />
  );
}

/**
 * A lesson's picture, matched to the light or dark theme, with its numbered markers. A clip plays as a short
 * loop, and as a still for people who ask for less motion. Before the first capture it shows a calm placeholder.
 */
/**
 * A close up of a picture around its first marker, for small thumbnails where the whole screen would be too busy.
 * The picture is enlarged 1.3 to 2.6 times and moved so the marked element sits in the middle, without showing past
 * the picture's edge.
 */
function Zoomed({ image, box, alt, priority }: { image: CapturedImage; box?: MarkerBox; alt: string; priority?: boolean }) {
  const scale = box ? Math.min(2.6, Math.max(1.3, 0.6 / Math.max(box.w, box.h))) : 1;
  const cx = box ? box.x + box.w / 2 : 0.5;
  const cy = box ? box.y + box.h / 2 : 0.5;
  const clamp = (c: number) => Math.min(Math.max(c * scale - 0.5, 0), scale - 1);
  return (
    <div className="relative aspect-[1440/900] overflow-hidden">
      {/* eslint-disable-next-line @next/next/no-img-element -- small pre-sized pictures, already compressed by pnpm learn:capture */}
      <img
        src={image.src}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        className="absolute max-w-none"
        style={{ width: `${scale * 100}%`, left: `${-clamp(cx) * 100}%`, top: `${-clamp(cy) * 100}%` }}
      />
    </div>
  );
}

export function Shot({
  shot,
  alt,
  icon,
  markers = true,
  markerLabel,
  zoom = false,
  priority,
  className,
}: {
  shot?: CapturedStep;
  alt: string;
  icon: string;
  markers?: boolean;
  /** Show only the first marker, numbered with this, such as a help step's own number. */
  markerLabel?: number;
  zoom?: boolean;
  priority?: boolean;
  className?: string;
}) {
  const frame = "relative overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10 shadow-[var(--shadow-lift)]";
  if (!shot?.light && !shot?.dark) {
    return (
      <div className={cn(frame, "flex aspect-[1440/900] items-center justify-center", className)}>
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <LearnIcon name={icon} aria-hidden className="size-12 text-clay/70" strokeWidth={1.2} />
          <span className="text-sm">Picture coming soon</span>
        </div>
      </div>
    );
  }
  const themes = [
    { key: "light" as const, image: shot.light ?? shot.dark!, boxes: shot.markers.light ?? shot.markers.dark ?? [], clip: shot.clip?.light, cls: "dark:hidden" },
    { key: "dark" as const, image: shot.dark ?? shot.light!, boxes: shot.markers.dark ?? shot.markers.light ?? [], clip: shot.clip?.dark, cls: "hidden dark:block" },
  ];
  return (
    <div className={cn(frame, className)}>
      {themes.map((t) => (
        <div key={t.key} className={cn("relative", t.cls)}>
          {zoom ? (
            <Zoomed image={t.image} box={t.boxes[0]} alt={alt} priority={priority} />
          ) : t.clip && t.clip.type === "webp" ? (
            <picture>
              <source media="(prefers-reduced-motion: reduce)" srcSet={t.clip.poster} />
              <Img image={{ ...t.image, src: t.clip.src }} alt={alt} priority={priority} />
            </picture>
          ) : t.clip && t.clip.type === "video" ? (
            <video autoPlay loop muted playsInline poster={t.clip.poster} width={t.image.width} height={t.image.height} className="block h-auto w-full motion-reduce:hidden" aria-label={alt}>
              <source src={t.clip.src} type="video/webm" />
              {t.clip.mp4 ? <source src={t.clip.mp4} type="video/mp4" /> : null}
            </video>
          ) : (
            <Img image={t.image} alt={alt} priority={priority} />
          )}
          {t.clip?.type === "video" ? <Img image={{ ...t.image, src: t.clip.poster }} alt={alt} className="hidden motion-reduce:block" /> : null}
          {markers && !zoom ? <Markers boxes={t.boxes} label={markerLabel} /> : null}
        </div>
      ))}
    </div>
  );
}
