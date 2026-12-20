import { planBounds, wallLength, type PlanGeometry } from "@/lib/plans/geometry";
import { cn } from "@/lib/utils";

const shape = (r: PlanGeometry["rooms"][number]) => r.outline ?? ([[r.x, r.y], [r.x + r.width, r.y], [r.x + r.width, r.y + r.depth], [r.x, r.y + r.depth]] as [number, number][]);

/**
 * A small drawing of a plan: its rooms filled and its walls drawn, for cards and previews. With draw set, the walls
 * draw themselves in, then the doors and windows, then the room names, as a plan does once it has been read.
 */
export function PlanOutline({ plan, className, draw = false, labels = false, title }: { plan: PlanGeometry; className?: string; draw?: boolean; labels?: boolean; title?: string }) {
  const b = planBounds(plan);
  const w = Math.max(1000, b.maxX - b.minX);
  const h = Math.max(1000, b.maxY - b.minY);
  const pad = Math.max(w, h) * 0.06;
  const stroke = Math.max(w, h) / 160;
  return (
    <svg viewBox={`${b.minX - pad} ${b.minY - pad} ${w + pad * 2} ${h + pad * 2}`} className={cn("block", className)} role="img" aria-label={title ?? `Plan with ${plan.rooms.length === 1 ? "1 room" : `${plan.rooms.length} rooms`}`} preserveAspectRatio="xMidYMid meet">
      {plan.rooms.map((r, i) => (
        <polygon key={r.id} points={shape(r).map(([x, y]) => `${x},${y}`).join(" ")} className={cn("fill-foreground/[0.06]", draw && "plan-draw-fill")} style={draw ? { animationDelay: `${1.6 + i * 0.05}s` } : undefined} />
      ))}
      {plan.walls.map((wall, i) => {
        const length = wallLength(wall);
        return (
          <line
            key={wall.id}
            x1={wall.x1}
            y1={wall.y1}
            x2={wall.x2}
            y2={wall.y2}
            strokeWidth={Math.max(stroke, wall.thickness * 0.9)}
            strokeLinecap="square"
            className={cn("stroke-foreground/80", draw && "plan-draw-line")}
            style={draw ? ({ strokeDasharray: length, strokeDashoffset: length, animationDelay: `${Math.min(1.2, i * 0.04)}s` } as React.CSSProperties) : undefined}
          />
        );
      })}
      {plan.openings.map((o, i) => {
        const wall = plan.walls.find((x) => x.id === o.wallId);
        if (!wall) return null;
        const length = wallLength(wall) || 1;
        const ux = (wall.x2 - wall.x1) / length;
        const uy = (wall.y2 - wall.y1) / length;
        return (
          <line
            key={o.id}
            x1={wall.x1 + ux * o.offset}
            y1={wall.y1 + uy * o.offset}
            x2={wall.x1 + ux * (o.offset + o.width)}
            y2={wall.y1 + uy * (o.offset + o.width)}
            strokeWidth={Math.max(stroke * 1.4, wall.thickness * 1.1)}
            className={cn(o.type === "door" ? "stroke-card" : "stroke-[#8fb0c2]", draw && "plan-draw-fade")}
            style={draw ? { animationDelay: `${1.3 + i * 0.03}s` } : undefined}
          />
        );
      })}
      {labels
        ? plan.rooms.map((r, i) => (
            <text key={r.id} x={r.x + r.width / 2} y={r.y + r.depth / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.max(w, h) / 34} className={cn("fill-foreground font-sans font-semibold", draw && "plan-draw-fade")} style={draw ? { animationDelay: `${1.9 + i * 0.06}s` } : undefined}>
              {r.name}
            </text>
          ))
        : null}
    </svg>
  );
}
