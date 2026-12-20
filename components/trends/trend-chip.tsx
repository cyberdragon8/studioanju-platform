import { Pill } from "@/components/ui/panel";

/**
 * The small On Trend chip beside a product or finish chosen with trends switched on, with its reason as the tooltip
 * and for screen readers, such as "On trend: warm clay neutrals, rising". Studio screens only, never to clients.
 */
export function TrendChip({ trend }: { trend: { label: string; reason: string } | null | undefined }) {
  if (!trend) return null;
  return (
    <span title={trend.reason} className="inline-flex">
      <Pill tone="teal">{trend.label}</Pill>
      <span className="sr-only">. {trend.reason}</span>
    </span>
  );
}
