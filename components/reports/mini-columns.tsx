import type { Month } from "@/lib/reports/periods";

/**
 * One small column chart per measure, side by side, each on its own scale because each counts something different.
 * Columns are thin with a rounded top and sit on one baseline, the latest month in full colour and earlier months
 * lighter. The total and the latest month are printed; every month is in each column's tooltip and in the table.
 */
export function MiniColumns({ series, months }: { series: { key: string; label: string; values: number[] }[]; months: Month[] }) {
  return (
    <ul aria-label="Each measure over the last twelve months" className="grid gap-px overflow-hidden rounded-2xl bg-border ring-1 ring-foreground/[0.06] sm:grid-cols-2 xl:grid-cols-4">
      {series.map((s) => {
        const max = Math.max(1, ...s.values);
        const total = s.values.reduce((a, b) => a + b, 0);
        const latest = s.values[s.values.length - 1] ?? 0;
        const width = 240;
        const height = 64;
        const slot = width / s.values.length;
        const bar = Math.min(12, slot - 4);
        return (
          <li key={s.key} className="bg-card p-4 sm:p-5">
            <p className="text-sm text-muted-foreground">{s.label}</p>
            <p className="mt-1 font-heading text-[1.6rem] leading-none">{total.toLocaleString("en-AU")}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              In twelve months, {latest.toLocaleString("en-AU")} in {months[months.length - 1]?.short}
            </p>
            <svg role="img" aria-label={`${s.label} by month: ${s.values.map((v, i) => `${months[i]?.label} ${v}`).join(", ")}`} viewBox={`0 0 ${width} ${height + 16}`} className="mt-3 h-auto w-full">
              <line x1="0" x2={width} y1={height} y2={height} style={{ stroke: "var(--border)", strokeWidth: 1 }} />
              {s.values.map((v, i) => {
                const h = v > 0 ? Math.max(3, (v / max) * (height - 4)) : 0;
                const x = i * slot + (slot - bar) / 2;
                return (
                  <g key={months[i]?.key ?? i}>
                    <rect x={i * slot} y={0} width={slot} height={height} fill="transparent">
                      <title>{`${months[i]?.label}: ${v}`}</title>
                    </rect>
                    {h > 0 ? (
                      <path
                        d={`M${x},${height} V${height - h + 3} a3,3 0 0 1 3,-3 h${bar - 6} a3,3 0 0 1 3,3 V${height} Z`}
                        style={{ fill: "var(--plum)", opacity: i === s.values.length - 1 ? 1 : 0.5 }}
                        pointerEvents="none"
                      />
                    ) : null}
                    {i === 0 || i === s.values.length - 1 ? (
                      <text x={i * slot + slot / 2} y={height + 13} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                        {months[i]?.short}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>
          </li>
        );
      })}
    </ul>
  );
}
